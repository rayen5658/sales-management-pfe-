const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

const DEMO_DATA_MIGRATIONS = new Set([
  '009_seed_orders.sql',
  '010_seed_regional_clients_orders.sql',
  '011_seed_tech_products.sql',
]);

function applyRenderUrls(env = process.env) {
  if (!env.RENDER_EXTERNAL_URL) return;
  env.FRONTEND_URL = env.FRONTEND_URL || env.RENDER_EXTERNAL_URL;
  env.BACKEND_URL = env.BACKEND_URL || env.RENDER_EXTERNAL_URL;
}

function validateStartupConfig(env = process.env) {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
    throw new Error('Set JWT_SECRET to a random secret at least 32 characters long.');
  }
}

async function runMigrations(pool, migrationsDir, { seedDemoData = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        filename   TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    const files = fs.readdirSync(migrationsDir)
      .filter(file => file.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (!seedDemoData && DEMO_DATA_MIGRATIONS.has(file)) {
        console.log(`  skip demo data ${file}`);
        continue;
      }

      const { rows } = await client.query(
        'SELECT 1 FROM _migrations WHERE filename = $1', [file]
      );
      if (rows.length > 0) {
        console.log(`  skip ${file}`);
        continue;
      }

      console.log(`  apply ${file}`);
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO _migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (error) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackError) {
          throw new Error(
            `Migration ${file} failed: ${error.message}; rollback failed: ${rollbackError.message}`
          );
        }
        throw new Error(`Migration ${file} failed: ${error.message}`);
      }
    }

    console.log('Migrations complete.');
  } finally {
    client.release();
  }
}

async function ensureInitialAdmin(pool, env = process.env) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query('SELECT pg_advisory_xact_lock(421017)');

    const existing = await client.query('SELECT id FROM app_user LIMIT 1');
    if (existing.rows.length > 0) {
      await client.query('COMMIT');
      transactionStarted = false;
      return false;
    }

    const email = env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
    const password = env.INITIAL_ADMIN_PASSWORD;
    if (!email || !password) {
      throw new Error(
        'The database has no users. Set INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD to create the first administrator.'
      );
    }
    if (password.length < 12) {
      throw new Error('INITIAL_ADMIN_PASSWORD must be at least 12 characters long.');
    }

    const role = await client.query(
      'SELECT id FROM role WHERE name = $1',
      ['Administrator']
    );
    if (role.rows.length === 0) {
      throw new Error('The Administrator role is missing from the database.');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await client.query(
      `INSERT INTO app_user (firstname, lastname, email, password_hash, status, role_id)
       VALUES ($1, $2, $3, $4, 'active', $5)`,
      ['Site', 'Administrator', email, passwordHash, role.rows[0].id]
    );
    await client.query('COMMIT');
    transactionStarted = false;
    console.log('Initial administrator created.');
    return true;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        throw new Error(
          `Initial administrator setup failed: ${error.message}; rollback failed: ${rollbackError.message}`
        );
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  applyRenderUrls,
  ensureInitialAdmin,
  runMigrations,
  validateStartupConfig,
};
