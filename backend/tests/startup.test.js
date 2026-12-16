const bcrypt = require('bcryptjs');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  applyRenderUrls,
  ensureInitialAdmin,
  runMigrations,
  validateStartupConfig,
} = require('../startup');

function createPool(client) {
  return {
    connect: jest.fn().mockResolvedValue(client),
  };
}

function createTempMigrations(files) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sales-management-migrations-'));
  for (const [name, sql] of Object.entries(files)) {
    fs.writeFileSync(path.join(directory, name), sql);
  }
  return directory;
}

describe('startup configuration', () => {
  it("uses Render's external URL for same-origin links when no override is set", () => {
    const env = { RENDER_EXTERNAL_URL: 'https://example.onrender.com' };
    applyRenderUrls(env);

    expect(env.FRONTEND_URL).toBe(env.RENDER_EXTERNAL_URL);
    expect(env.BACKEND_URL).toBe(env.RENDER_EXTERNAL_URL);
  });

  it('preserves explicit public URL overrides', () => {
    const env = {
      RENDER_EXTERNAL_URL: 'https://example.onrender.com',
      FRONTEND_URL: 'https://custom.example.com',
    };
    applyRenderUrls(env);

    expect(env.FRONTEND_URL).toBe('https://custom.example.com');
    expect(env.BACKEND_URL).toBe(env.RENDER_EXTERNAL_URL);
  });

  it('requires a long JWT secret', () => {
    expect(() => validateStartupConfig({ JWT_SECRET: 'too-short' })).toThrow(/32 characters/);
    expect(() => validateStartupConfig({ JWT_SECRET: 'a'.repeat(32) })).not.toThrow();
  });
});

describe('runMigrations', () => {
  it('applies ordered schema migrations but skips sample-data migrations by default', async () => {
    const directory = createTempMigrations({
      '002_second.sql': 'SECOND MIGRATION',
      '009_seed_orders.sql': 'SAMPLE DATA',
      '000_first.sql': 'FIRST MIGRATION',
    });

    const applied = [];
    const statements = [];
    const client = {
      query: jest.fn(async (sql, params = []) => {
        statements.push(sql);
        if (sql.startsWith('SELECT 1 FROM _migrations')) {
          return { rows: applied.includes(params[0]) ? [{}] : [] };
        }
        if (sql.startsWith('INSERT INTO _migrations')) {
          applied.push(params[0]);
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    };

    try {
      await runMigrations(createPool(client), directory);

      expect(applied).toEqual(['000_first.sql', '002_second.sql']);
      expect(statements).toContain('FIRST MIGRATION');
      expect(statements).toContain('SECOND MIGRATION');
      expect(statements).not.toContain('SAMPLE DATA');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('runs the initial schema before dependent migrations and leaves sample data out', async () => {
    const applied = [];
    const client = {
      query: jest.fn(async (sql, params = []) => {
        if (sql.startsWith('SELECT 1 FROM _migrations')) {
          return { rows: applied.includes(params[0]) ? [{}] : [] };
        }
        if (sql.startsWith('INSERT INTO _migrations')) {
          applied.push(params[0]);
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    };

    await runMigrations(
      createPool(client),
      path.join(__dirname, '..', 'migrations')
    );

    expect(applied[0]).toBe('000_initial_schema.sql');
    expect(applied).not.toContain('009_seed_orders.sql');
    expect(applied).not.toContain('010_seed_regional_clients_orders.sql');
    expect(applied).not.toContain('011_seed_tech_products.sql');
    expect(applied.indexOf('021_product_variants.sql'))
      .toBeLessThan(applied.indexOf('022_variant_reorder_level.sql'));
  });

  it('rolls back and stops when a migration fails', async () => {
    const directory = createTempMigrations({
      '001_broken.sql': 'BROKEN MIGRATION',
      '002_later.sql': 'LATER MIGRATION',
    });
    const statements = [];
    const client = {
      query: jest.fn(async sql => {
        statements.push(sql);
        if (sql === 'BROKEN MIGRATION') throw new Error('schema mismatch');
        return { rows: [] };
      }),
      release: jest.fn(),
    };

    try {
      await expect(runMigrations(createPool(client), directory))
        .rejects.toThrow('Migration 001_broken.sql failed: schema mismatch');
      expect(statements).toContain('ROLLBACK');
      expect(statements).not.toContain('LATER MIGRATION');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('ensureInitialAdmin', () => {
  it('creates a password-hashed Administrator when the database is empty', async () => {
    let insertParameters;
    const client = {
      query: jest.fn(async (sql, params = []) => {
        if (sql === 'SELECT id FROM app_user LIMIT 1') return { rows: [] };
        if (sql.includes('FROM role')) return { rows: [{ id: 1 }] };
        if (sql.startsWith('INSERT INTO app_user')) insertParameters = params;
        return { rows: [] };
      }),
      release: jest.fn(),
    };

    await expect(ensureInitialAdmin(createPool(client), {
      INITIAL_ADMIN_EMAIL: 'Owner@Example.com',
      INITIAL_ADMIN_PASSWORD: 'a-long-unique-password',
    })).resolves.toBe(true);

    expect(insertParameters[2]).toBe('owner@example.com');
    expect(await bcrypt.compare('a-long-unique-password', insertParameters[3])).toBe(true);
  });

  it('does not require bootstrap credentials once a user already exists', async () => {
    const client = {
      query: jest.fn(async sql => (
        sql === 'SELECT id FROM app_user LIMIT 1' ? { rows: [{ id: 1 }] } : { rows: [] }
      )),
      release: jest.fn(),
    };

    await expect(ensureInitialAdmin(createPool(client), {})).resolves.toBe(false);
  });

  it('refuses to start an empty database without a strong initial password', async () => {
    const client = {
      query: jest.fn(async sql => (
        sql === 'SELECT id FROM app_user LIMIT 1' ? { rows: [] } : { rows: [{ id: 1 }] }
      )),
      release: jest.fn(),
    };

    await expect(ensureInitialAdmin(createPool(client), {
      INITIAL_ADMIN_EMAIL: 'owner@example.com',
      INITIAL_ADMIN_PASSWORD: 'short',
    })).rejects.toThrow(/at least 12 characters/);
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });
});
