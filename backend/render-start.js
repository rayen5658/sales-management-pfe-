/**
 * render-start.js — production entry point used by Render.
 * Runs migrations first, then starts the Express server.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const fs   = require('fs');
const { Pool } = require('pg');

// ── Wait until Postgres accepts connections ───────────────────────────────────
async function waitForDb(retries = 12, delayMs = 3000) {
  const pool = new Pool({
    host:     process.env.DB_HOST,
    port:     Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME,
    user:     process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 5000,
  });
  for (let i = 1; i <= retries; i++) {
    try {
      const c = await pool.connect();
      c.release();
      await pool.end();
      console.log('Database is ready.');
      return;
    } catch {
      console.log(`Waiting for database… attempt ${i}/${retries}`);
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
  await pool.end();
  console.warn('Could not reach database after all retries — starting anyway.');
}

// ── Run SQL migrations in order ───────────────────────────────────────────────
async function runMigrations() {
  const pool = new Pool({
    host:     process.env.DB_HOST,
    port:     Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME,
    user:     process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  });

  const migrationsDir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort();

  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        filename   TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    for (const file of files) {
      const { rows } = await client.query(
        'SELECT 1 FROM _migrations WHERE filename = $1', [file]
      );
      if (rows.length > 0) {
        console.log(`  skip  ${file}`);
        continue;
      }
      console.log(`  apply ${file}`);
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO _migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`  ERROR in ${file}: ${err.message} (continuing)`);
      }
    }
    console.log('Migrations complete.');
  } finally {
    client.release();
    await pool.end();
  }
}

// ── Boot ──────────────────────────────────────────────────────────────────────
(async () => {
  await waitForDb();

  try {
    await runMigrations();
  } catch (err) {
    console.error('Migration runner failed (non-fatal):', err.message);
  }

  const app  = require('./app');
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(`Sales Management System running on port ${PORT}`);
  });
})();
