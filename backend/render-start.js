const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const { Pool } = require('pg');
const {
  applyRenderUrls,
  ensureInitialAdmin,
  runMigrations,
  validateStartupConfig,
} = require('./startup');

async function waitForDb(pool, retries = 12, delayMs = 3000) {
  let lastError;
  for (let i = 1; i <= retries; i++) {
    try {
      const c = await pool.connect();
      c.release();
      console.log('Database is ready.');
      return;
    } catch (error) {
      lastError = error;
      console.log(`Waiting for database… attempt ${i}/${retries}`);
      if (i < retries) await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  throw new Error(`Could not connect to the database after ${retries} attempts: ${lastError.message}`);
}

async function start() {
  applyRenderUrls();
  validateStartupConfig();
  const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 5000,
  });
  try {
    await waitForDb(pool);
    await runMigrations(pool, path.join(__dirname, 'migrations'), {
      seedDemoData: process.env.SEED_DEMO_DATA === 'true',
    });
    await ensureInitialAdmin(pool);
  } finally {
    await pool.end();
  }

  const app = require('./app');
  const port = process.env.PORT || 5000;
  return app.listen(port, () => {
    console.log(`Sales Management System running on port ${port}`);
  });
}

if (require.main === module) {
  start().catch(error => {
    console.error('Startup failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { start, waitForDb };
