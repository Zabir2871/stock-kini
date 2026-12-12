-- Stock Kini database schema. Safe to run many times (everything is IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user',          -- 'user' | 'admin'
  student_id    TEXT,
  course        TEXT,
  disabled      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users (lower(username));

-- "Quick login" tokens remembered on a device. Only a hash is stored.
CREATE TABLE IF NOT EXISTS device_tokens (
  id           SERIAL PRIMARY KEY,
  user_id      INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  label        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS companies (
  symbol             TEXT PRIMARY KEY,
  name               TEXT,
  industry           TEXT,             -- DSE's own sector name, e.g. "Pharmaceuticals & Chemicals"
  sector             TEXT,             -- broad group derived from industry, e.g. "Manufacturing"
  category           TEXT,             -- A / B / G / N / Z
  instrument_type    TEXT DEFAULT 'equity', -- equity | mutual_fund | bond | other
  face_value         DOUBLE PRECISION,
  market_lot         INT,
  paid_up_capital    DOUBLE PRECISION, -- Taka (million on DSE pages is converted)
  authorized_capital DOUBLE PRECISION,
  total_shares       DOUBLE PRECISION,
  eps                DOUBLE PRECISION,
  nav                DOUBLE PRECISION,
  pe                 DOUBLE PRECISION,
  dividend_yield     DOUBLE PRECISION,
  year_end           TEXT,
  agm_date           TEXT,
  listing_year       TEXT,
  website            TEXT,
  logo_url           TEXT,             -- found automatically
  logo_override      TEXT,             -- set by the superuser (URL or data: URI)
  indices            TEXT[] NOT NULL DEFAULT '{}', -- DSEX / DSES / DS30 membership
  details            JSONB,            -- raw profile: shareholding, dividends, financials...
  details_updated_at TIMESTAMPTZ,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS daily_prices (
  symbol   TEXT NOT NULL,
  date     DATE NOT NULL,
  open     DOUBLE PRECISION,
  high     DOUBLE PRECISION,
  low      DOUBLE PRECISION,
  close    DOUBLE PRECISION,
  ltp      DOUBLE PRECISION,
  ycp      DOUBLE PRECISION,
  trades   INT,
  value_mn DOUBLE PRECISION,
  volume   BIGINT,
  PRIMARY KEY (symbol, date)
);
CREATE INDEX IF NOT EXISTS daily_prices_date ON daily_prices (date);

CREATE TABLE IF NOT EXISTS index_daily (
  date          DATE PRIMARY KEY,
  dsex          DOUBLE PRECISION,
  dses          DOUBLE PRECISION,
  ds30          DOUBLE PRECISION,
  dgen          DOUBLE PRECISION,
  trades        BIGINT,
  volume        BIGINT,
  value_mn      DOUBLE PRECISION,
  market_cap_mn DOUBLE PRECISION
);

-- Latest snapshot of the live board (one row per instrument).
CREATE TABLE IF NOT EXISTS live_quotes (
  symbol     TEXT PRIMARY KEY,
  ltp        DOUBLE PRECISION,
  open       DOUBLE PRECISION,
  high       DOUBLE PRECISION,
  low        DOUBLE PRECISION,
  close      DOUBLE PRECISION,
  ycp        DOUBLE PRECISION,
  change     DOUBLE PRECISION,
  change_pct DOUBLE PRECISION,
  trades     INT,
  value_mn   DOUBLE PRECISION,
  volume     BIGINT,
  trade_date DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS live_meta (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Intraday ticks (kept for a few days) so today's line can be drawn.
CREATE TABLE IF NOT EXISTS intraday_ticks (
  symbol TEXT NOT NULL,          -- trading code or index code (DSEX, DSES, DS30)
  ts     TIMESTAMPTZ NOT NULL,
  price  DOUBLE PRECISION NOT NULL,
  volume BIGINT,
  PRIMARY KEY (symbol, ts)
);

CREATE TABLE IF NOT EXISTS orders (
  id            SERIAL PRIMARY KEY,
  user_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol        TEXT NOT NULL,
  side          TEXT NOT NULL,              -- buy | sell
  order_type    TEXT NOT NULL,              -- market | limit | historical
  quantity      INT NOT NULL,
  limit_price   DOUBLE PRECISION,
  status        TEXT NOT NULL,              -- open | filled | cancelled | expired | rejected
  trade_date    DATE NOT NULL,              -- session the order belongs to
  placed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at     TIMESTAMPTZ,
  fill_price    DOUBLE PRECISION,
  ledger_id     INT,
  rationale     TEXT,
  tags          TEXT[] NOT NULL DEFAULT '{}',
  context       JSONB,
  status_note   TEXT
);
CREATE INDEX IF NOT EXISTS orders_user ON orders (user_id, placed_at DESC);
CREATE INDEX IF NOT EXISTS orders_open ON orders (status) WHERE status = 'open';

-- Every money or share movement. Holdings and balances are derived from this.
CREATE TABLE IF NOT EXISTS ledger (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,     -- deposit | withdraw | buy | sell | dividend | bonus | fee
  symbol      TEXT,
  quantity    INT,
  price       DOUBLE PRECISION,
  gross       DOUBLE PRECISION,  -- quantity * price
  fees        DOUBLE PRECISION NOT NULL DEFAULT 0,
  cash        DOUBLE PRECISION NOT NULL,  -- signed effect on cash
  trade_date  DATE NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  order_id    INT,
  rationale   TEXT,
  tags        TEXT[] NOT NULL DEFAULT '{}',
  context     JSONB,
  note        TEXT,
  created_by  INT                -- who made it (a superuser may adjust for a student)
);
CREATE INDEX IF NOT EXISTS ledger_user ON ledger (user_id, trade_date, id);

CREATE TABLE IF NOT EXISTS watchlist (
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol  TEXT NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, symbol)
);

CREATE TABLE IF NOT EXISTS notes (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol     TEXT,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS forecasts (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol     TEXT NOT NULL,
  model      TEXT NOT NULL,
  params     JSONB,
  base_date  DATE NOT NULL,
  horizon    INT NOT NULL,
  points     JSONB NOT NULL,     -- [{date, value, lo, hi}]
  backtest   JSONB,              -- error metrics at the time it was saved
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id             SERIAL PRIMARY KEY,
  actor_id       INT,
  action         TEXT NOT NULL,
  target_user_id INT,
  details        JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sync_log (
  id          SERIAL PRIMARY KEY,
  job         TEXT NOT NULL,
  ok          BOOLEAN NOT NULL,
  rows        INT,
  message     TEXT,
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

-- v2 ------------------------------------------------------------------------

-- Dividends and bonus shares by record date. user_id NULL = applies to everyone (from DSE or the superuser);
-- a user id = a student's own entry that only affects their account.
CREATE TABLE IF NOT EXISTS corporate_actions (
  id             SERIAL PRIMARY KEY,
  symbol         TEXT NOT NULL,
  record_date    DATE NOT NULL,
  cash_per_share DOUBLE PRECISION NOT NULL DEFAULT 0,  -- Taka per share
  stock_pct      DOUBLE PRECISION NOT NULL DEFAULT 0,  -- bonus shares, % of holding
  source         TEXT NOT NULL DEFAULT 'manual',       -- dse-news | manual
  note           TEXT,
  user_id        INT REFERENCES users(id) ON DELETE CASCADE,
  created_by     INT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS corporate_actions_unique ON corporate_actions (symbol, record_date, COALESCE(user_id, 0));

ALTER TABLE companies ADD COLUMN IF NOT EXISTS details_attempted_at TIMESTAMPTZ;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS details_error TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS news_scanned_at TIMESTAMPTZ;

-- v2.1 ----------------------------------------------------------------------
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT;               -- "auto:<seed>" or an uploaded data: URI
ALTER TABLE companies ADD COLUMN IF NOT EXISTS industry_source TEXT;  -- dse-list | profile | manual
ALTER TABLE companies ADD COLUMN IF NOT EXISTS board TEXT;            -- PUBLIC | DEBT | YIELD | ...
ALTER TABLE companies ADD COLUMN IF NOT EXISTS listed BOOLEAN;        -- true when on DSE's company list
ALTER TABLE live_quotes ADD COLUMN IF NOT EXISTS board TEXT;
