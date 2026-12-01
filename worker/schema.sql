-- CABAL Revolution Stock Portal - Cloudflare D1 (SQLite) Schema

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  shop_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'supplier',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS master_items (
  item_id TEXT PRIMARY KEY,
  item_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  server TEXT NOT NULL DEFAULT 'CABAL Revolution',
  has_custom_option INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  image_url TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT 'ชิ้น',
  base_price REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stock_items (
  stock_uid TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  server TEXT NOT NULL DEFAULT 'CABAL Revolution',
  supplier_id TEXT NOT NULL,
  custom_note TEXT NOT NULL DEFAULT '',
  price_cost REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'STOCKED',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  order_ref TEXT NOT NULL DEFAULT '',
  lot_id TEXT NOT NULL DEFAULT '',
  queued_at TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_stock_status ON stock_items (status, item_id);
CREATE INDEX IF NOT EXISTS idx_stock_supplier ON stock_items (supplier_id, status);
CREATE INDEX IF NOT EXISTS idx_stock_lot ON stock_items (lot_id);

CREATE TABLE IF NOT EXISTS queue_logs (
  log_id TEXT PRIMARY KEY,
  stock_uid TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_logs_ts ON queue_logs (timestamp);

CREATE TABLE IF NOT EXISTS storefront_media (
  media_id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  caption TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS storefront_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS login_attempts (
  username TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL DEFAULT 0
);

-- Per-user "ราคาตั้งตลาด" board (categories -> items -> prices), stored as one JSON blob per user.
CREATE TABLE IF NOT EXISTS price_boards (
  user_id TEXT PRIMARY KEY,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

-- Opt-in public link for a user's price board (#/price/<share_code>). Owner identity is never exposed.
CREATE TABLE IF NOT EXISTS price_shares (
  user_id TEXT PRIMARY KEY,
  share_code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

-- Default Storefront Settings
INSERT OR IGNORE INTO storefront_settings (key, value) VALUES
  ('shop_title', 'CABAL Revolution Shop'),
  ('shop_subtitle', 'เช็กสต็อกไอเทม CABAL Revolution พร้อมส่งแบบเรียลไทม์ จากผู้ฝากขายในเกม'),
  ('notice_text', 'สนใจชิ้นไหน กดดูรายละเอียดแล้วคัดลอกข้อความส่งให้แอดมินได้เลย'),
  ('contact_facebook', ''),
  ('contact_line', ''),
  ('contact_discord', '');

-- Default Master Items (only inserted if item_id not yet present)
INSERT OR IGNORE INTO master_items (item_id, item_name, category, server, has_custom_option, is_active, image_url, description, unit, base_price) VALUES
  ('I-1', 'Alz', 'Currency', 'CABAL Revolution', 0, 1, '', 'สกุลเงินหลักสำหรับซื้อขายในเกม', 'M', 15),
  ('I-2', 'Upgrade Core', 'Material', 'CABAL Revolution', 0, 1, '', 'หินอัปเกรดอุปกรณ์', 'ก้อน', 0),
  ('I-3', 'Safeguard (ใบกันแตก)', 'Material', 'CABAL Revolution', 0, 1, '', 'ใบป้องกันไอเทมแตกเวลาตีบวก', 'ใบ', 0),
  ('I-4', 'รถ RW3 EX 2 (มีออปชั่น)', 'Vehicle', 'CABAL Revolution', 1, 1, '', 'มอเตอร์ไซค์ยอดนิยม เลือกระดับ EX และ + ได้', 'คัน', 3500),
  ('I-5', 'Weapon / Armor (มีออปชั่น)', 'Equipment', 'CABAL Revolution', 1, 1, '', 'อาวุธและชุดเกราะคัดออปชั่น', 'ชิ้น', 0);
