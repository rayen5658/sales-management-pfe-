CREATE TABLE IF NOT EXISTS role (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE
);

INSERT INTO role (name) VALUES
  ('Administrator'),
  ('Manager'),
  ('Sales Agent')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS app_user (
  id SERIAL PRIMARY KEY,
  firstname VARCHAR(100) NOT NULL,
  lastname VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  last_login TIMESTAMP,
  role_id INTEGER NOT NULL REFERENCES role(id) ON DELETE RESTRICT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS category (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT,
  image VARCHAR(500),
  parent_id INTEGER REFERENCES category(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS product (
  id SERIAL PRIMARY KEY,
  reference VARCHAR(100) UNIQUE,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  image VARCHAR(500),
  category_id INTEGER REFERENCES category(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS client (
  id SERIAL PRIMARY KEY,
  company_name VARCHAR(200) NOT NULL,
  address TEXT,
  region VARCHAR(100),
  email VARCHAR(255),
  phone VARCHAR(30),
  segment VARCHAR(50),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales_order (
  id SERIAL PRIMARY KEY,
  order_date TIMESTAMP NOT NULL DEFAULT NOW(),
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  amount_ht NUMERIC(12,2) NOT NULL DEFAULT 0,
  tva NUMERIC(12,2) NOT NULL DEFAULT 0,
  amount_ttc NUMERIC(12,2) NOT NULL DEFAULT 0,
  cancel_reason VARCHAR(500),
  client_id INTEGER REFERENCES client(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES app_user(id) ON DELETE SET NULL,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS order_line (
  id SERIAL PRIMARY KEY,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL,
  subtotal NUMERIC(12,2) NOT NULL,
  order_id INTEGER NOT NULL REFERENCES sales_order(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES product(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES app_user(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  details TEXT,
  timestamp TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_category_id ON product(category_id);
CREATE INDEX IF NOT EXISTS idx_client_company_name ON client(company_name);
CREATE INDEX IF NOT EXISTS idx_sales_order_date ON sales_order(order_date);
CREATE INDEX IF NOT EXISTS idx_sales_order_client_id ON sales_order(client_id);
CREATE INDEX IF NOT EXISTS idx_order_line_order_id ON order_line(order_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_timestamp ON audit_log(timestamp);
