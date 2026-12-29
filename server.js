'use strict';
/*
 * Instant Print — multi-shop QR print ordering server.
 * Data: DATABASE_URL set ho to direct Postgres (Supabase free Postgres chalega) —
 * tables server start par apne aap ban jaate hain, manual SQL kabhi nahi chahiye.
 * DATABASE_URL na ho to local JSON file + uploads/ folder (bina setup ke local test).
 */
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || '').replace(/\/+$/, '');
const ADMIN_PIN = process.env.ADMIN_PIN || '1234';
const REG_FEE = 149;
const REG_FEE_UPI = 'sachinpal1971-4@okicici';
const USE_PG = Boolean(process.env.DATABASE_URL);

const app = express();
app.use(express.json({ limit: '1mb' }));

/* Static files: public/ folder ho to wahan se, warna flat layout (sab files
 * repo root mein) — phone se upload karne par folder aksar nahi banta. */
const PUBLIC_DIR = path.join(__dirname, 'public');
const STATIC_DIR = fs.existsSync(path.join(PUBLIC_DIR, 'index.html')) ? PUBLIC_DIR : __dirname;

/* Flat mode mein server ki apni files download na hon. */
const BLOCKED = /^\/(server\.js|package(-lock)?\.json|\.env.*|render\.yaml|supabase-schema\.sql|README\.md|\.gitignore|data\/.*|uploads\/.*|node_modules\/.*)$/i;
app.use((req, res, next) => {
  if (BLOCKED.test(req.path)) return res.status(404).send('Not found');
  next();
});

/* Icons dono jagah se chalein: /icon-192.png (flat) aur /icons/icon-192.png (public/). */
app.get(['/icon-:size.png', '/icons/icon-:size.png'], (req, res) => {
  const name = 'icon-' + req.params.size + '.png';
  if (!/^icon-[a-z0-9-]+\.png$/i.test(name)) return res.status(404).send('Not found');
  const candidates = [path.join(STATIC_DIR, name), path.join(STATIC_DIR, 'icons', name)];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) return res.status(404).send('Not found');
  res.sendFile(found);
});

app.use(express.static(STATIC_DIR, { maxAge: '1h', index: false }));

/* ---------------- PIN hashing (scrypt) ---------------- */
function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyPin(pin, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const test = crypto.scryptSync(String(pin), salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

/* ---------------- Sessions (in-memory) ---------------- */
const sessions = new Map(); // token -> {shopCode, expires}
const adminSessions = new Map(); // token -> expires
function newSession(map, value) {
  const token = crypto.randomBytes(24).toString('hex');
  map.set(token, value);
  return token;
}
function shopAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '') || req.query.token;
  const s = token && sessions.get(token);
  if (!s || s.expires < Date.now()) return res.status(401).json({ error: 'Login dobara karein.' });
  req.shopCode = s.shopCode;
  next();
}
function adminAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const exp = token && adminSessions.get(token);
  if (!exp || exp < Date.now()) return res.status(401).json({ error: 'Admin login dobara karein.' });
  next();
}

/* ---------------- Login rate limit ---------------- */
const loginAttempts = new Map(); // key -> {count, lockedUntil}
function loginBlocked(key) {
  const a = loginAttempts.get(key);
  return a && a.lockedUntil > Date.now();
}
function loginFailed(key) {
  const a = loginAttempts.get(key) || { count: 0, lockedUntil: 0 };
  a.count += 1;
  if (a.count >= 5) { a.lockedUntil = Date.now() + 10 * 60 * 1000; a.count = 0; }
  loginAttempts.set(key, a);
}
function loginOk(key) { loginAttempts.delete(key); }

/* ---------------- Storage layer ----------------
 * Production: DATABASE_URL set ho to direct Postgres (pg package).
 * Tables/indexes server start par apne aap ban jaate hain — manual SQL kabhi nahi.
 * Customer files Postgres mein bytea ke roop mein rehti hain (koi alag bucket nahi).
 * DATABASE_URL na ho to local JSON file + uploads/ folder (bina setup ke local test).
 */
let db;
let fileStore; // {save(buffer, name, mime) -> storagePath|null, localPath(path)}

const SCHEMA_SQL = `
create table if not exists shops (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  owner_name text default '',
  mobile text default '',
  pin_hash text,
  status text not null default 'pending',
  upi_ids jsonb not null default '[]'::jsonb,
  bw_rate numeric not null default 5,
  colour_rate numeric not null default 15,
  utr text default '',
  fee_exempt boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  shop_code text not null references shops(code),
  token text not null,
  secret text not null,
  customer_name text default '',
  customer_mobile text default '',
  mode text not null default 'document',
  colour text not null default 'bw',
  copies int not null default 1,
  paper_size text not null default 'A4',
  sides text not null default 'single',
  page_range text default '',
  note text default '',
  pages int not null default 1,
  amount numeric not null default 0,
  status text not null default 'payment_pending',
  status_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create table if not exists order_files (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  shop_code text not null,
  file_name text not null,
  mime_type text default '',
  data bytea,
  size_bytes int not null default 0,
  created_at timestamptz not null default now()
);
-- Agar purani koshish se aadhi tables ban gayi hon to missing columns jod dein
alter table orders add column if not exists status_at timestamptz not null default now();
alter table order_files add column if not exists data bytea;
alter table order_files add column if not exists size_bytes int not null default 0;
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_name = 'order_files' and column_name = 'storage_path') then
    alter table order_files alter column storage_path drop not null;
  end if;
end $$;
create index if not exists idx_orders_shop on orders(shop_code, created_at desc);
create index if not exists idx_orders_token on orders(token);
create index if not exists idx_files_order on order_files(order_id);
alter table shops enable row level security;
alter table orders enable row level security;
alter table order_files enable row level security;
`;

// Order Ready/Collected hone ke 48 ghante baad file bytes delete (order record rehta hai)
const CLEANUP_SQL = `
update order_files f set data = null
where f.data is not null
  and exists (select 1 from orders o
              where o.id = f.order_id
                and o.status in ('ready', 'collected')
                and o.status_at < now() - interval '48 hours')`;

if (USE_PG) {
  const { Pool } = require('pg');
  const conn = process.env.DATABASE_URL;
  const needsSsl = /supabase\.(co|com)/.test(conn);
  const pool = new Pool({
    connectionString: conn,
    ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
    max: 5, // Supabase transaction pooler (port 6543) ke saath bhi theek chalta hai
  });
  const q = async (text, params) => (await pool.query(text, params)).rows;
  const one = async (text, params) => (await q(text, params))[0] || null;

  const SHOP_COLS = ['code', 'name', 'owner_name', 'mobile', 'pin_hash', 'status', 'upi_ids', 'bw_rate', 'colour_rate', 'utr', 'fee_exempt'];
  const ORDER_COLS = ['shop_code', 'token', 'secret', 'customer_name', 'customer_mobile', 'mode', 'colour', 'copies', 'paper_size', 'sides', 'page_range', 'note', 'pages', 'amount', 'status'];
  function insertSql(table, cols, obj) {
    const used = cols.filter((c) => obj[c] !== undefined);
    const vals = used.map((c) => (c === 'upi_ids' ? JSON.stringify(obj[c] || []) : obj[c]));
    const ph = used.map((_, i) => '$' + (i + 1)).join(', ');
    return { text: `insert into ${table} (${used.join(', ')}) values (${ph}) returning *`, vals };
  }
  function updateSql(table, cols, patch, whereCol) {
    const used = cols.filter((c) => patch[c] !== undefined);
    const sets = used.map((c, i) => `${c} = $${i + 1}`);
    const vals = used.map((c) => (c === 'upi_ids' ? JSON.stringify(patch[c] || []) : patch[c]));
    if (table === 'orders' && patch.status !== undefined) sets.push('status_at = now()');
    return { text: `update ${table} set ${sets.join(', ')} where ${whereCol} = $${used.length + 1} returning *`, vals };
  }
  const FILE_META = 'id, order_id, shop_code, file_name, mime_type, size_bytes, created_at, (data is not null) as available';

  db = {
    async init() {
      await pool.query(SCHEMA_SQL);
      console.log('Database tables taiyaar hain (auto-schema).');
    },
    async cleanupFiles() {
      const r = await pool.query(CLEANUP_SQL);
      if (r.rowCount) console.log('Purani order files saaf ki gayin:', r.rowCount);
    },
    async getShop(code) { return one('select * from shops where code = $1', [code]); },
    async getShopByMobile(mobile) { return one('select * from shops where mobile = $1', [mobile]); },
    async listShops() { return q('select * from shops order by created_at desc'); },
    async createShop(shop) { const s = insertSql('shops', SHOP_COLS, shop); return one(s.text, s.vals); },
    async updateShop(code, patch) { const s = updateSql('shops', SHOP_COLS, patch, 'code'); return one(s.text, [...s.vals, code]); },
    async createOrder(order) { const s = insertSql('orders', ORDER_COLS, order); return one(s.text, s.vals); },
    async listOrders(shopCode) { return q('select * from orders where shop_code = $1 order by created_at desc limit 200', [shopCode]); },
    async getOrder(id) { return one('select * from orders where id = $1', [id]); },
    async findOrderByToken(token) { return one('select * from orders where token = $1 order by created_at desc limit 1', [token]); },
    async updateOrder(id, patch) { const s = updateSql('orders', ORDER_COLS, patch, 'id'); return one(s.text, [...s.vals, id]); },
    async addFile(file, buffer) {
      return one(
        'insert into order_files (order_id, shop_code, file_name, mime_type, data, size_bytes) values ($1, $2, $3, $4, $5, $6) returning ' + FILE_META,
        [file.order_id, file.shop_code, file.file_name, file.mime_type, buffer, buffer.length]
      );
    },
    async listFiles(orderId) { return q('select ' + FILE_META + ' from order_files where order_id = $1 order by created_at', [orderId]); },
    async getFile(id) { return one('select ' + FILE_META + ' from order_files where id = $1', [id]); },
    async getFileData(id) {
      const row = await one('select data from order_files where id = $1', [id]);
      return row && row.data ? row.data : null; // bytea -> Buffer
    },
  };
  fileStore = {
    async save() { return null; }, // bytes seedha Postgres mein jaate hain (db.addFile)
    localPath() { return null; },
  };
} else {
  const DATA_FILE = path.join(__dirname, 'data', 'db.json');
  const UPLOAD_DIR = path.join(__dirname, 'uploads');
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  let data = { shops: [], orders: [], files: [] };
  if (fs.existsSync(DATA_FILE)) {
    try { data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) { /* fresh start */ }
  }
  const persist = () => fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
  const now = () => new Date().toISOString();
  db = {
    async init() { /* local mode: kuch setup nahi chahiye */ },
    async cleanupFiles() {
      const cutoff = Date.now() - 48 * 3600 * 1000;
      let changed = false;
      for (const f of data.files) {
        if (!f.available) continue;
        const o = data.orders.find((x) => x.id === f.order_id);
        if (o && (o.status === 'ready' || o.status === 'collected') &&
            new Date(o.status_at || o.created_at).getTime() < cutoff) {
          try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(f.storage_path || ''))); } catch (e) { /* already gone */ }
          f.available = false;
          changed = true;
        }
      }
      if (changed) persist();
    },
    async getShop(code) { return data.shops.find((s) => s.code === code) || null; },
    async getShopByMobile(mobile) { return data.shops.find((s) => s.mobile === mobile) || null; },
    async listShops() { return [...data.shops].sort((a, b) => b.created_at.localeCompare(a.created_at)); },
    async createShop(shop) { shop.id = crypto.randomUUID(); shop.created_at = now(); data.shops.push(shop); persist(); return shop; },
    async updateShop(code, patch) { const s = data.shops.find((x) => x.code === code); Object.assign(s, patch); persist(); return s; },
    async createOrder(order) { order.id = crypto.randomUUID(); order.created_at = now(); order.status_at = order.created_at; data.orders.push(order); persist(); return order; },
    async listOrders(shopCode) { return data.orders.filter((o) => o.shop_code === shopCode).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 200); },
    async getOrder(id) { return data.orders.find((o) => o.id === id) || null; },
    async findOrderByToken(token) { return data.orders.filter((o) => o.token === token).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] || null; },
    async updateOrder(id, patch) {
      const o = data.orders.find((x) => x.id === id);
      Object.assign(o, patch);
      if (patch.status !== undefined) o.status_at = now();
      persist(); return o;
    },
    async addFile(file, buffer) {
      const p = crypto.randomUUID() + '-' + file.file_name.replace(/[^\w.\-]+/g, '_');
      fs.writeFileSync(path.join(UPLOAD_DIR, p), buffer);
      file.id = crypto.randomUUID(); file.created_at = now();
      file.storage_path = p; file.size_bytes = buffer.length; file.available = true;
      data.files.push(file); persist(); return file;
    },
    async listFiles(orderId) { return data.files.filter((f) => f.order_id === orderId); },
    async getFile(id) { return data.files.find((f) => f.id === id) || null; },
    async getFileData() { return null; }, // local mode mein file disk se jaati hai
  };
  fileStore = {
    async save() { return null; },
    localPath(p) { return p ? path.join(UPLOAD_DIR, path.basename(p)) : null; },
  };
}

/* ---------------- Seed owner shop ---------------- */
async function seed() {
  const existing = await db.getShop('INSTANTPRINT');
  if (!existing) {
    await db.createShop({
      code: 'INSTANTPRINT',
      name: 'Instant Print',
      owner_name: 'Sachin Verma',
      mobile: '',
      pin_hash: null, // pehle login par owner PIN set karega
      status: 'active',
      upi_ids: ['sachinpal1971-4@okicici', 'sachinpal1971@okhdfcbank'],
      bw_rate: 5,
      colour_rate: 15,
      utr: '',
      fee_exempt: true,
    });
    console.log('Seed shop INSTANTPRINT created (PIN pehle login par set hoga).');
  }
}

function publicShop(s) {
  return { code: s.code, name: s.name, status: s.status, upi_ids: s.upi_ids || [], bw_rate: Number(s.bw_rate), colour_rate: Number(s.colour_rate) };
}
function cleanMobile(m) { return String(m || '').replace(/\D/g, '').slice(-10); }
function slugCode(name) {
  const base = String(name || 'SHOP').toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 14) || 'SHOP';
  return base;
}

/* ---------------- Public APIs ---------------- */
app.get('/healthz', (req, res) => res.json({ ok: true, storage: USE_PG ? 'postgres' : 'local' }));

app.get('/api/config', (req, res) => {
  res.json({ baseUrl: BASE_URL, regFee: REG_FEE, regFeeUpi: REG_FEE_UPI });
});

app.get('/api/shop/public/:code', async (req, res) => {
  try {
    const shop = await db.getShop(String(req.params.code).toUpperCase());
    if (!shop) return res.status(404).json({ error: 'Ye dukaan nahi mili. QR dobara scan karein.' });
    res.json(publicShop(shop));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* Shop signup (₹149 payment + UTR ke baad pending) */
app.post('/api/signup', async (req, res) => {
  try {
    const { name, owner_name, mobile, pin, utr } = req.body || {};
    if (!name || !mobile || !pin || !utr) return res.status(400).json({ error: 'Sab details bharein — dukaan ka naam, mobile, PIN aur payment ka UTR number.' });
    if (String(pin).length < 4) return res.status(400).json({ error: 'PIN kam se kam 4 digit ka rakhein.' });
    const mob = cleanMobile(mobile);
    if (mob.length !== 10) return res.status(400).json({ error: 'Sahi 10 digit mobile number daalein.' });
    if (await db.getShopByMobile(mob)) return res.status(409).json({ error: 'Is mobile number se dukaan pehle se registered hai. Shop login karein.' });
    let code = slugCode(name);
    if (await db.getShop(code)) code = code + Math.floor(100 + Math.random() * 900);
    const shop = await db.createShop({
      code, name: String(name).trim(), owner_name: String(owner_name || '').trim(), mobile: mob,
      pin_hash: hashPin(pin), status: 'pending', upi_ids: [], bw_rate: 5, colour_rate: 15,
      utr: String(utr).trim(), fee_exempt: false,
    });
    res.json({ code: shop.code, status: shop.status, message: 'Registration ho gaya. Payment verify hone ke baad aapki dukaan activate kar di jayegi.' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* Shop login (code ya mobile + PIN) */
app.post('/api/shop/login', async (req, res) => {
  try {
    const { id, pin } = req.body || {};
    if (!id || !pin) return res.status(400).json({ error: 'Shop code/mobile aur PIN daalein.' });
    const key = 'shop:' + String(id).toUpperCase();
    if (loginBlocked(key)) return res.status(429).json({ error: 'Bahut baar galat PIN. 10 minute baad try karein.' });
    let shop = await db.getShop(String(id).toUpperCase());
    if (!shop) shop = await db.getShopByMobile(cleanMobile(id));
    if (!shop) { loginFailed(key); return res.status(404).json({ error: 'Dukaan nahi mili. Code/mobile check karein.' }); }
    if (!shop.pin_hash) {
      // Pehla login: owner apna PIN set karta hai (sirf seed shop ke liye)
      if (String(pin).length < 4) return res.status(400).json({ error: 'Apna naya PIN kam se kam 4 digit ka rakhein.' });
      shop = await db.updateShop(shop.code, { pin_hash: hashPin(pin) });
    } else if (!verifyPin(pin, shop.pin_hash)) {
      loginFailed(key);
      return res.status(401).json({ error: 'PIN galat hai.' });
    }
    loginOk(key);
    if (shop.status === 'pending') return res.status(403).json({ error: 'Aapki dukaan abhi activate nahi hui hai. Payment verify hone ke baad activate kar di jayegi.', status: 'pending', code: shop.code });
    if (shop.status !== 'active') return res.status(403).json({ error: 'Ye dukaan abhi band hai. Admin se sampark karein.', status: shop.status, code: shop.code });
    const token = newSession(sessions, { shopCode: shop.code, expires: Date.now() + 7 * 24 * 3600 * 1000 });
    res.json({ token, shop: { ...publicShop(shop), owner_name: shop.owner_name, mobile: shop.mobile } });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ---------------- Customer order ---------------- */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 10 },
  fileFilter(req, file, cb) {
    const ok = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'].includes(file.mimetype);
    cb(ok ? null : new Error('Sirf PDF, JPG ya PNG file chalegi.'), ok);
  },
});

function effectivePages(totalPages, pageRange) {
  const total = Math.max(1, parseInt(totalPages, 10) || 1);
  if (!pageRange) return total;
  let count = 0;
  for (const part of String(pageRange).split(',')) {
    const m = part.trim().match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) count += Math.max(0, Math.min(total, +m[2]) - Math.max(1, +m[1]) + 1);
    else if (/^\d+$/.test(part.trim())) count += 1;
  }
  return Math.max(1, Math.min(total, count || total));
}

app.post('/api/order', upload.array('files', 10), async (req, res) => {
  try {
    const b = req.body || {};
    const shop = await db.getShop(String(b.shop_code || '').toUpperCase());
    if (!shop) return res.status(404).json({ error: 'Dukaan nahi mili.' });
    if (shop.status !== 'active') return res.status(403).json({ error: 'Ye dukaan abhi activate nahi hui hai. Print ke liye dukaan par sampark karein.' });
    if (!req.files || req.files.length === 0) return res.status(400).json({ error: 'Kam se kam ek file/photo upload karein.' });

    const mode = b.mode === 'idcard' ? 'idcard' : 'document';
    const colour = b.colour === 'colour' ? 'colour' : 'bw';
    const copies = Math.min(100, Math.max(1, parseInt(b.copies, 10) || 1));
    const rate = colour === 'colour' ? Number(shop.colour_rate) : Number(shop.bw_rate);
    const pages = mode === 'idcard' ? 1 : effectivePages(b.total_pages, b.page_range);
    const amount = Math.round(pages * copies * rate * 100) / 100;

    let token;
    for (let i = 0; i < 20; i++) {
      token = 'IP-' + Math.floor(1000 + Math.random() * 9000);
      const clash = await db.findOrderByToken(token);
      if (!clash || clash.shop_code !== shop.code) break;
    }
    const secret = crypto.randomBytes(12).toString('hex');
    const order = await db.createOrder({
      shop_code: shop.code, token, secret,
      customer_name: String(b.customer_name || '').slice(0, 80),
      customer_mobile: cleanMobile(b.customer_mobile),
      mode, colour, copies,
      paper_size: ['A4', 'A3', 'Letter', 'Legal'].includes(b.paper_size) ? b.paper_size : 'A4',
      sides: b.sides === 'double' ? 'double' : 'single',
      page_range: String(b.page_range || '').slice(0, 60),
      note: String(b.note || '').slice(0, 300),
      pages, amount, status: 'payment_pending',
    });
    for (const f of req.files) {
      await db.addFile({ order_id: order.id, shop_code: shop.code, file_name: f.originalname, mime_type: f.mimetype }, f.buffer);
    }
    res.json({ token, secret, amount, pages, copies, rate, status: order.status, shop_name: shop.name });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* Price preview (payment se pehle) */
app.post('/api/price', async (req, res) => {
  try {
    const b = req.body || {};
    const shop = await db.getShop(String(b.shop_code || '').toUpperCase());
    if (!shop) return res.status(404).json({ error: 'Dukaan nahi mili.' });
    const colour = b.colour === 'colour' ? 'colour' : 'bw';
    const copies = Math.min(100, Math.max(1, parseInt(b.copies, 10) || 1));
    const rate = colour === 'colour' ? Number(shop.colour_rate) : Number(shop.bw_rate);
    const pages = b.mode === 'idcard' ? 1 : effectivePages(b.total_pages, b.page_range);
    res.json({ pages, copies, rate, amount: Math.round(pages * copies * rate * 100) / 100 });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* Order status (token + secret) */
app.get('/api/order/status', async (req, res) => {
  try {
    const order = await db.findOrderByToken(String(req.query.token || ''));
    if (!order || order.secret !== String(req.query.secret || '')) return res.status(404).json({ error: 'Order nahi mila.' });
    const shop = await db.getShop(order.shop_code);
    res.json({ token: order.token, status: order.status, amount: Number(order.amount), shop_name: shop ? shop.name : '', created_at: order.created_at });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ---------------- Shop dashboard APIs ---------------- */
app.get('/api/shop/orders', shopAuth, async (req, res) => {
  try {
    const orders = await db.listOrders(req.shopCode);
    const out = [];
    for (const o of orders) {
      const files = await db.listFiles(o.id);
      const fileOut = [];
      for (const f of files) {
        fileOut.push({ id: f.id, file_name: f.file_name, mime_type: f.mime_type, available: f.available !== false, url: null });
      }
      const { secret, ...safe } = o;
      out.push({ ...safe, amount: Number(o.amount), files: fileOut });
    }
    res.json({ orders: out });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/shop/order/:id/status', shopAuth, async (req, res) => {
  try {
    const order = await db.getOrder(req.params.id);
    if (!order || order.shop_code !== req.shopCode) return res.status(404).json({ error: 'Order nahi mila.' });
    const allowed = ['payment_pending', 'payment_confirmed', 'printing', 'ready', 'collected'];
    if (!allowed.includes(req.body.status)) return res.status(400).json({ error: 'Galat status.' });
    const updated = await db.updateOrder(order.id, { status: req.body.status });
    res.json({ id: updated.id, status: updated.status });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/files/:id', shopAuth, async (req, res) => {
  try {
    const file = await db.getFile(req.params.id);
    if (!file || file.shop_code !== req.shopCode) return res.status(404).json({ error: 'File nahi mili.' });
    if (file.available === false) return res.status(410).json({ error: 'Ye file delete ho chuki hai (Ready hone ke 48 ghante baad files apne aap saaf ho jaati hain).' });
    res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
    if (req.query.download) res.setHeader('Content-Disposition', 'attachment; filename="' + file.file_name.replace(/"/g, '') + '"');
    const bytes = await db.getFileData(file.id); // Postgres bytea mode
    if (bytes) return res.end(bytes);
    const local = fileStore.localPath(file.storage_path); // local fallback mode
    if (!local || !fs.existsSync(local)) return res.status(404).json({ error: 'File nahi mili.' });
    fs.createReadStream(local).pipe(res);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/shop/settings', shopAuth, async (req, res) => {
  const shop = await db.getShop(req.shopCode);
  res.json({ shop: { ...publicShop(shop), owner_name: shop.owner_name, mobile: shop.mobile } });
});

app.post('/api/shop/settings', shopAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const patch = {};
    if (b.name) patch.name = String(b.name).trim().slice(0, 80);
    if (Array.isArray(b.upi_ids)) patch.upi_ids = b.upi_ids.map((u) => String(u).trim()).filter(Boolean).slice(0, 5);
    if (b.bw_rate !== undefined) patch.bw_rate = Math.max(0, Number(b.bw_rate) || 0);
    if (b.colour_rate !== undefined) patch.colour_rate = Math.max(0, Number(b.colour_rate) || 0);
    if (b.new_pin) {
      if (String(b.new_pin).length < 4) return res.status(400).json({ error: 'PIN kam se kam 4 digit ka rakhein.' });
      patch.pin_hash = hashPin(b.new_pin);
    }
    const shop = await db.updateShop(req.shopCode, patch);
    res.json({ shop: { ...publicShop(shop), owner_name: shop.owner_name, mobile: shop.mobile } });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* ---------------- Admin APIs ---------------- */
app.post('/api/admin/login', (req, res) => {
  const key = 'admin';
  if (loginBlocked(key)) return res.status(429).json({ error: 'Bahut baar galat PIN. 10 minute baad try karein.' });
  if (String(req.body.pin || '') !== String(ADMIN_PIN)) { loginFailed(key); return res.status(401).json({ error: 'Admin PIN galat hai.' }); }
  loginOk(key);
  const token = newSession(adminSessions, Date.now() + 24 * 3600 * 1000);
  res.json({ token });
});

app.get('/api/admin/shops', adminAuth, async (req, res) => {
  try {
    const shops = await db.listShops();
    res.json({ shops: shops.map((s) => ({ code: s.code, name: s.name, owner_name: s.owner_name, mobile: s.mobile, status: s.status, utr: s.utr, fee_exempt: s.fee_exempt, created_at: s.created_at })) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/admin/shop/:code/status', adminAuth, async (req, res) => {
  try {
    const shop = await db.getShop(String(req.params.code).toUpperCase());
    if (!shop) return res.status(404).json({ error: 'Dukaan nahi mili.' });
    const allowed = ['active', 'rejected', 'deactivated', 'pending'];
    if (!allowed.includes(req.body.status)) return res.status(400).json({ error: 'Galat status.' });
    if (shop.code === 'INSTANTPRINT' && req.body.status !== 'active') return res.status(400).json({ error: 'Apni dukaan band nahi kar sakte.' });
    const updated = await db.updateShop(shop.code, { status: req.body.status });
    res.json({ code: updated.code, status: updated.status });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

/* SPA fallback */
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(STATIC_DIR, 'index.html'));
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File bahut badi hai. Har file 25MB se chhoti rakhein.' });
  res.status(400).json({ error: err.message || 'Kuch gadbad ho gayi.' });
});

db.init()
  .then(seed)
  .then(() => db.cleanupFiles().catch((e) => console.error('Cleanup error:', e.message)))
  .then(() => {
    setInterval(() => db.cleanupFiles().catch((e) => console.error('Cleanup error:', e.message)), 6 * 3600 * 1000).unref();
    app.listen(PORT, () => console.log('Instant Print chal raha hai: http://localhost:' + PORT + ' (storage: ' + (USE_PG ? 'Postgres' : 'local') + ')'));
  })
  .catch((e) => { console.error('Start error:', e.message); process.exit(1); });
