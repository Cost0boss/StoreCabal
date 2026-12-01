/**
 * CABAL Revolution Stock Portal – Cloudflare Workers + D1 Backend
 * Drop-in replacement for backend/Code.gs using the exact same POST JSON contract.
 */

const CONFIG = {
  TOKEN_TTL_MS: 12 * 60 * 60 * 1000,
  SERVER_NAME: 'CABAL Revolution',
  MAX_QTY_PER_ADD: 200,
  LOGIN_MAX_FAILS: 5,
  LOGIN_WINDOW_MS: 10 * 60 * 1000
};

const STATUS = {
  STOCKED: 'STOCKED',
  AVAILABLE: 'AVAILABLE',
  RESERVED: 'RESERVED',
  SOLD: 'SOLD',
  WITHDRAWN: 'WITHDRAWN'
};

const DEFAULT_SETTINGS = {
  shop_title: 'CABAL Revolution Shop',
  shop_subtitle: 'เช็กสต็อกไอเทม CABAL Revolution พร้อมส่งแบบเรียลไทม์ จากผู้ฝากขายในเกม',
  notice_text: 'สนใจชิ้นไหน กดดูรายละเอียดแล้วคัดลอกข้อความส่งให้แอดมินได้เลย',
  contact_facebook: '',
  contact_line: '',
  contact_discord: ''
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

class ApiError extends Error {
  constructor(message, code = 'BAD_REQUEST') {
    super(message);
    this.code = code;
  }
}

/* ============================== ENTRYPOINT ============================== */
export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method === 'GET') {
      return jsonOut({ ok: true, data: { service: 'cabal-inventory-worker', time: nowIso() } });
    }
    if (request.method !== 'POST') {
      return jsonOut({ ok: false, error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' }, 405);
    }

    try {
      const raw = await request.text();
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        throw new ApiError('Invalid JSON body', 'BAD_REQUEST');
      }
      const data = await dispatch(body, env);
      return jsonOut({ ok: true, data });
    } catch (err) {
      if (err instanceof ApiError) {
        return jsonOut({ ok: false, error: err.message, code: err.code });
      }
      console.error(err?.stack || err);
      return jsonOut({ ok: false, error: 'Internal error', code: 'INTERNAL' }, 500);
    }
  }
};

function jsonOut(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS }
  });
}

/* ============================== CRYPTO & AUTH ============================== */
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64UrlEncode(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64UrlDecode(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function safeEq(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function requireSecrets(env) {
  const tokenSecret = str(env.TOKEN_SECRET);
  const pwSalt = str(env.PW_SALT);
  if (!tokenSecret || !pwSalt) {
    throw new ApiError('ยังไม่ได้ตั้งค่า TOKEN_SECRET / PW_SALT ใน Worker', 'NOT_SETUP');
  }
  return { tokenSecret, pwSalt };
}

async function hashPassword(pw, salt) {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`${salt}:${pw}`));
  let bin = '';
  const bytes = new Uint8Array(digest);
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

async function signData(data, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return b64UrlEncode(new Uint8Array(sig));
}

async function issueToken(user, secret) {
  const payload = b64UrlEncode(enc.encode(JSON.stringify({ uid: user.user_id, exp: Date.now() + CONFIG.TOKEN_TTL_MS })));
  const sig = await signData(payload, secret);
  return `${payload}.${sig}`;
}

async function verifyToken(token, env) {
  const { tokenSecret } = requireSecrets(env);
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    throw new ApiError('Unauthorized', 'UNAUTHORIZED');
  }
  const [payloadPart, sigPart] = token.split('.');
  const expectedSig = await signData(payloadPart, tokenSecret);
  if (!safeEq(expectedSig, sigPart)) throw new ApiError('Unauthorized', 'UNAUTHORIZED');

  let p;
  try {
    p = JSON.parse(dec.decode(b64UrlDecode(payloadPart)));
  } catch {
    throw new ApiError('Unauthorized', 'UNAUTHORIZED');
  }
  if (!p?.exp || p.exp < Date.now()) throw new ApiError('Session expired', 'UNAUTHORIZED');

  const user = await env.DB.prepare('SELECT * FROM users WHERE user_id = ?').bind(p.uid).first();
  if (!user || str(user.status).toLowerCase() !== 'active') {
    throw new ApiError('Account suspended or not found', 'UNAUTHORIZED');
  }
  return normalizeUserRow(user);
}

/* ============================== HELPERS ============================== */
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const nowIso = () => new Date().toISOString();
const newUid = (prefix) => `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;
const normNote = (n) => String(n ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const variantKey = (s) => `${s.item_id}|${normNote(s.custom_note)}`;
const lotOf = (s) => s.lot_id || s.stock_uid;

function defaultUnitForName(name) {
  const n = str(name).toLowerCase();
  if (/\balz\b/.test(n)) return 'M';
  if (/safeguard|ใบกันแตก/.test(n)) return 'ใบ';
  if (/rw3|blue|รถ|bike/.test(n)) return 'คัน';
  if (/core/.test(n)) return 'ก้อน';
  return 'ชิ้น';
}

function normalizeUserRow(u) {
  return {
    ...u,
    username: str(u.username).toLowerCase(),
    role: str(u.role).toLowerCase() === 'admin' ? 'admin' : 'supplier',
    status: str(u.status || 'active').toLowerCase()
  };
}

function publicUser(u) {
  const nu = normalizeUserRow(u);
  return {
    user_id: nu.user_id,
    username: nu.username,
    shop_name: nu.shop_name,
    role: nu.role,
    status: nu.status,
    created_at: nu.created_at
  };
}

function formatItem(it) {
  return {
    item_id: it.item_id,
    item_name: it.item_name,
    category: it.category || '',
    server: CONFIG.SERVER_NAME,
    has_custom_option: Boolean(it.has_custom_option),
    is_active: Boolean(it.is_active),
    image_url: it.image_url || '',
    description: it.description || '',
    unit: it.unit || defaultUnitForName(it.item_name),
    base_price: Number(it.base_price) || 0
  };
}

function bangkokStamp() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('day')}/${get('month')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

function logStmt(db, stockUid, action, actorId, note, ts = nowIso()) {
  return db
    .prepare('INSERT INTO queue_logs (log_id, stock_uid, action, actor_id, timestamp, note) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(newUid('L'), stockUid, action, actorId, ts, note);
}

function stockInsertStmt(db, row) {
  return db
    .prepare(
      'INSERT INTO stock_items (stock_uid, item_id, server, supplier_id, custom_note, price_cost, status, created_at, updated_at, order_ref, lot_id, queued_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(
      row.stock_uid,
      row.item_id,
      row.server,
      row.supplier_id,
      row.custom_note,
      row.price_cost,
      row.status,
      row.created_at,
      row.updated_at,
      row.order_ref,
      row.lot_id,
      row.queued_at
    );
}

const AVAILABLE_SQL = `
  SELECT rowid AS _row, *
  FROM stock_items
  WHERE status = 'AVAILABLE'
  ORDER BY (CASE WHEN queued_at != '' THEN queued_at ELSE created_at END) ASC, rowid ASC
`;

async function getQueueMap(db) {
  const { results } = await db.prepare(AVAILABLE_SQL).all();
  const groups = {};
  const map = {};
  for (const s of results) {
    const k = variantKey(s);
    const g = (groups[k] ||= { lots: [], idx: {} });
    const lot = lotOf(s);
    if (g.idx[lot] === undefined) {
      g.idx[lot] = g.lots.length;
      g.lots.push(lot);
    }
  }
  for (const s of results) {
    const k = variantKey(s);
    const g = groups[k];
    const lot = lotOf(s);
    map[s.stock_uid] = { pos: g.idx[lot] + 1, total: g.lots.length, lot };
  }
  return map;
}

async function readSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM storefront_settings').all();
  const out = { ...DEFAULT_SETTINGS };
  for (const r of results) {
    if (r.key && Object.prototype.hasOwnProperty.call(out, r.key)) {
      out[r.key] = str(r.value);
    }
  }
  return out;
}

async function buildPlan(db, p, withCandidates) {
  const qty = Math.floor(Number(p.qty));
  if (!(qty >= 1) || qty > 1000) throw new ApiError('จำนวนไม่ถูกต้อง');
  const rawItem = await db.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(str(p.item_id)).first();
  if (!rawItem) throw new ApiError('ไม่พบไอเทม', 'NOT_FOUND');
  const item = formatItem(rawItem);
  const variant = str(p.variant);

  const { results: itemAvail } = await db
    .prepare(
      `SELECT rowid AS _row, * FROM stock_items
       WHERE status = 'AVAILABLE' AND item_id = ?
       ORDER BY (CASE WHEN queued_at != '' THEN queued_at ELSE created_at END) ASC, rowid ASC`
    )
    .bind(item.item_id)
    .all();

  const avail = item.has_custom_option ? itemAvail.filter((s) => normNote(s.custom_note) === normNote(variant)) : itemAvail;
  const qmap = await getQueueMap(db);

  let picked;
  let manual = false;
  const manualUids = Array.isArray(p.stock_uids) ? p.stock_uids.map(str).filter(Boolean) : [];
  if (manualUids.length) {
    if (manualUids.length !== qty) throw new ApiError('จำนวนที่เลือกไม่ตรงกับจำนวนที่สั่ง');
    const byUid = Object.fromEntries(itemAvail.map((s) => [s.stock_uid, s]));
    picked = manualUids.map((u) => {
      if (!byUid[u]) throw new ApiError(`ชิ้น ${u} ไม่อยู่ในสถานะ AVAILABLE แล้ว`, 'CONFLICT');
      return byUid[u];
    });
    manual = true;
  } else {
    picked = avail.slice(0, qty);
  }

  const { results: users } = await db.prepare('SELECT user_id, shop_name FROM users').all();
  const shopMap = Object.fromEntries(users.map((u) => [u.user_id, u.shop_name]));
  const decorate = ({ _row, ...s }) => ({
    ...s,
    shop_name: shopMap[s.supplier_id] || s.supplier_id,
    queue_position: qmap[s.stock_uid]?.pos || 0
  });

  const bySupplier = {};
  for (const s of picked) {
    const n = shopMap[s.supplier_id] || s.supplier_id;
    bySupplier[n] = (bySupplier[n] || 0) + 1;
  }

  const out = {
    item,
    variant,
    qty,
    available: avail.length,
    shortfall: Math.max(0, qty - picked.length),
    manual,
    picked: picked.map(decorate),
    by_supplier: Object.entries(bySupplier).map(([shop_name, count]) => ({ shop_name, count })),
    _picked_raw: picked
  };
  if (withCandidates && item.has_custom_option) {
    out.candidates = itemAvail.map(decorate);
  }
  return out;
}

/* ============================== ROUTER ============================== */
const ROUTES = {
  login:                    [loginHandler, null],
  public_catalog:           [publicCatalogHandler, null],
  me:                       [meHandler, ['admin', 'supplier']],
  change_password:          [changePasswordHandler, ['admin', 'supplier']],
  master_items:             [masterItemsHandler, ['admin', 'supplier']],
  variants:                 [variantsHandler, ['admin', 'supplier']],
  price_board_get:          [priceBoardGetHandler, ['admin', 'supplier']],
  price_board_save:         [priceBoardSaveHandler, ['admin', 'supplier']],
  price_share_get:          [priceShareGetHandler, ['admin', 'supplier']],
  price_share_set:          [priceShareSetHandler, ['admin', 'supplier']],
  price_public:             [pricePublicHandler, null],

  supplier_dashboard:      [supplierDashboardHandler, ['supplier']],
  add_stock:                [addStockHandler, ['supplier']],
  my_stock:                 [myStockHandler, ['supplier']],
  withdraw:                 [withdrawHandler, ['supplier']],
  enqueue:                  [enqueueHandler, ['supplier']],
  unqueue:                  [unqueueHandler, ['supplier']],
  update_stock_price:       [updateStockPriceHandler, ['admin', 'supplier']],

  admin_overview:           [adminOverviewHandler, ['admin']],
  admin_supplier_stock:     [adminSupplierStockHandler, ['admin']],
  admin_add_stock:          [adminAddStockHandler, ['admin']],
  admin_adjust_stock:       [adminAdjustStockHandler, ['admin']],
  fifo_preview:             [fifoPreviewHandler, ['admin']],
  fifo_confirm:             [fifoConfirmHandler, ['admin']],
  queue_board:              [queueBoardHandler, ['admin']],
  queue_move:               [queueMoveHandler, ['admin']],
  lot_update:               [lotUpdateHandler, ['admin']],
  order_list:               [orderListHandler, ['admin']],
  order_update:             [orderUpdateHandler, ['admin']],
  item_upsert:              [itemUpsertHandler, ['admin']],
  item_toggle:              [itemToggleHandler, ['admin']],
  item_delete:              [itemDeleteHandler, ['admin']],
  media_list:               [mediaListHandler, ['admin']],
  media_upsert:             [mediaUpsertHandler, ['admin']],
  media_delete:             [mediaDeleteHandler, ['admin']],
  storefront_settings_save: [storefrontSettingsSaveHandler, ['admin']],
  user_list:                [userListHandler, ['admin']],
  user_create:              [userCreateHandler, ['admin']],
  user_update:              [userUpdateHandler, ['admin']],
  logs_list:                [logsListHandler, ['admin']]
};

async function dispatch(body, env) {
  const route = ROUTES[body?.action];
  if (!route) throw new ApiError('Unknown action', 'NOT_FOUND');
  const [handler, roles] = route;
  const payload = body.payload || {};
  let actor = null;
  if (roles) {
    actor = await verifyToken(body.token, env);
    if (!roles.includes(actor.role)) throw new ApiError('Forbidden', 'FORBIDDEN');
  }
  return handler(payload, actor, env);
}

/* ============================== HANDLERS ============================== */
async function loginHandler(p, _actor, env) {
  const { tokenSecret, pwSalt } = requireSecrets(env);
  const username = str(p.username).toLowerCase();
  const password = str(p.password);
  if (!username || !password) throw new ApiError('กรอกชื่อผู้ใช้และรหัสผ่าน');

  // Auto-bootstrap admin user on first login if users table is empty & ADMIN_INIT_PASSWORD is set
  const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM users').first();
  if (Number(countRow?.cnt || 0) === 0) {
    const initPw = str(env.ADMIN_INIT_PASSWORD);
    if (!initPw) {
      throw new ApiError('ยังไม่มีบัญชีแอดมิน: กรุณาตั้งค่า ADMIN_INIT_PASSWORD ใน Worker Secret', 'NOT_SETUP');
    }
    if (username === 'admin' && safeEq(password, initPw)) {
      const hash = await hashPassword(initPw, pwSalt);
      await env.DB.prepare(
        'INSERT INTO users (user_id, username, password_hash, shop_name, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
        .bind('U-ADMIN', 'admin', hash, 'Admin', 'admin', 'active', nowIso())
        .run();
    }
  }

  const nowMs = Date.now();
  const attempt = await env.DB.prepare('SELECT fails, reset_at FROM login_attempts WHERE username = ?').bind(username).first();
  if (attempt && attempt.reset_at > nowMs && attempt.fails >= CONFIG.LOGIN_MAX_FAILS) {
    throw new ApiError('ล็อกอินผิดหลายครั้ง กรุณารอสักครู่', 'RATE_LIMIT');
  }

  const rawUser = await env.DB.prepare('SELECT * FROM users WHERE lower(username) = ?').bind(username).first();
  const pwHash = await hashPassword(password, pwSalt);
  if (!rawUser || !safeEq(rawUser.password_hash, pwHash)) {
    const nextFails = attempt && attempt.reset_at > nowMs ? Number(attempt.fails) + 1 : 1;
    const nextReset = attempt && attempt.reset_at > nowMs ? attempt.reset_at : nowMs + CONFIG.LOGIN_WINDOW_MS;
    await env.DB.prepare(
      'INSERT INTO login_attempts (username, fails, reset_at) VALUES (?, ?, ?) ON CONFLICT(username) DO UPDATE SET fails = excluded.fails, reset_at = excluded.reset_at'
    )
      .bind(username, nextFails, nextReset)
      .run();
    throw new ApiError('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', 'BAD_CREDENTIALS');
  }

  const user = normalizeUserRow(rawUser);
  if (user.status !== 'active') throw new ApiError('บัญชีถูกระงับ', 'SUSPENDED');
  await env.DB.prepare('DELETE FROM login_attempts WHERE username = ?').bind(username).run();

  const token = await issueToken(user, tokenSecret);
  return { token, user: publicUser(user) };
}

function meHandler(_p, actor) {
  return publicUser(actor);
}

async function changePasswordHandler(p, actor, env) {
  const { pwSalt } = requireSecrets(env);
  const oldPw = str(p.old_password);
  const newPw = str(p.new_password);
  if (newPw.length < 8) throw new ApiError('รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร');
  const row = await env.DB.prepare('SELECT password_hash FROM users WHERE user_id = ?').bind(actor.user_id).first();
  const oldHash = await hashPassword(oldPw, pwSalt);
  if (!row || !safeEq(row.password_hash, oldHash)) throw new ApiError('รหัสผ่านเดิมไม่ถูกต้อง');
  const newHash = await hashPassword(newPw, pwSalt);
  await env.DB.prepare('UPDATE users SET password_hash = ? WHERE user_id = ?').bind(newHash, actor.user_id).run();
  return { changed: true };
}

async function masterItemsHandler(_p, actor, env) {
  const sql = actor.role === 'admin' ? 'SELECT * FROM master_items ORDER BY rowid ASC' : 'SELECT * FROM master_items WHERE is_active = 1 ORDER BY rowid ASC';
  const { results } = await env.DB.prepare(sql).all();
  return results.map(formatItem);
}

async function variantsHandler(_p, actor, env) {
  const { results: avail } = await env.DB.prepare(
    "SELECT stock_uid, item_id, supplier_id, custom_note, lot_id FROM stock_items WHERE status = 'AVAILABLE' ORDER BY created_at ASC, rowid ASC"
  ).all();
  const { results: users } = await env.DB.prepare('SELECT user_id, shop_name FROM users').all();
  const shopMap = Object.fromEntries(users.map((u) => [u.user_id, u.shop_name]));

  const out = {};
  for (const s of avail) {
    const list = (out[s.item_id] ||= {});
    const k = normNote(s.custom_note);
    const v = (list[k] ||= { variant: s.custom_note || '', count: 0, suppliers: {}, _lots: new Set() });
    v.count++;
    v._lots.add(lotOf(s));
    if (actor.role === 'admin') {
      const n = shopMap[s.supplier_id] || s.supplier_id;
      v.suppliers[n] = (v.suppliers[n] || 0) + 1;
    }
  }
  return Object.fromEntries(
    Object.entries(out).map(([id, map]) => [
      id,
      Object.values(map).map(({ _lots, ...v }) => ({ ...v, lots: _lots.size }))
    ])
  );
}

/* ---------- supplier ---------- */
async function supplierDashboardHandler(_p, actor, env) {
  const { results } = await env.DB.prepare('SELECT status, price_cost FROM stock_items WHERE supplier_id = ?').bind(actor.user_id).all();
  const counts = { STOCKED: 0, AVAILABLE: 0, RESERVED: 0, SOLD: 0, WITHDRAWN: 0 };
  let soldValue = 0;
  for (const s of results) {
    counts[s.status] = (counts[s.status] || 0) + 1;
    if (s.status === STATUS.SOLD) soldValue += Number(s.price_cost) || 0;
  }
  return { counts, total: results.length, sold_cost_value: soldValue };
}

async function addStockHandler(p, actor, env) {
  const qty = Math.floor(Number(p.qty));
  if (!(qty >= 1) || qty > CONFIG.MAX_QTY_PER_ADD) throw new ApiError(`จำนวนต้องอยู่ระหว่าง 1-${CONFIG.MAX_QTY_PER_ADD}`);
  const cost = Number(p.price_cost || 0);
  if (!(cost >= 0)) throw new ApiError('ราคาทุนไม่ถูกต้อง');
  const item = await env.DB.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(str(p.item_id)).first();
  if (!item || !item.is_active) throw new ApiError('ไม่พบไอเทมหรือถูกปิดใช้งาน');

  const note = item.has_custom_option ? str(p.custom_note).slice(0, 500) : '';
  const enqueue = p.enqueue === true;
  const lot = enqueue ? newUid('LOT') : '';
  const base = Date.now();
  const created = [];
  const stmts = [];

  for (let i = 0; i < qty; i++) {
    const ts = new Date(base + i).toISOString();
    const uid = newUid('STK');
    created.push(uid);
    stmts.push(
      stockInsertStmt(env.DB, {
        stock_uid: uid,
        item_id: item.item_id,
        server: CONFIG.SERVER_NAME,
        supplier_id: actor.user_id,
        custom_note: note,
        price_cost: cost,
        status: enqueue ? STATUS.AVAILABLE : STATUS.STOCKED,
        created_at: ts,
        updated_at: ts,
        order_ref: '',
        lot_id: lot,
        queued_at: enqueue ? ts : ''
      })
    );
    stmts.push(logStmt(env.DB, uid, 'ADD', actor.user_id, `${enqueue ? 'ลงและเข้าคิว' : 'ลงคลัง'} ${i + 1}/${qty}`, ts));
  }
  await env.DB.batch(stmts);
  return { created };
}

async function myStockHandler(_p, actor, env) {
  const [{ results: mine }, { results: items }, qmap] = await Promise.all([
    env.DB.prepare('SELECT * FROM stock_items WHERE supplier_id = ? ORDER BY created_at DESC, rowid DESC').bind(actor.user_id).all(),
    env.DB.prepare('SELECT item_id, item_name, unit FROM master_items').all(),
    getQueueMap(env.DB)
  ]);
  const itemMap = Object.fromEntries(items.map((i) => [i.item_id, i]));
  return mine.map((s) => {
    const it = itemMap[s.item_id] || {};
    const q = s.status === STATUS.AVAILABLE ? qmap[s.stock_uid] : null;
    return {
      ...s,
      item_name: it.item_name || s.item_id,
      unit: it.unit || defaultUnitForName(it.item_name || ''),
      queue_position: q ? q.pos : null,
      queue_total: q ? q.total : null
    };
  });
}

async function withdrawHandler(p, actor, env) {
  const uids = (Array.isArray(p.stock_uids) ? p.stock_uids : [p.stock_uid]).map(str).filter(Boolean);
  if (!uids.length) throw new ApiError('ไม่ได้ระบุรายการ');
  const { results } = await env.DB.prepare('SELECT stock_uid, supplier_id, status FROM stock_items WHERE supplier_id = ?').bind(actor.user_id).all();
  const byUid = Object.fromEntries(results.map((s) => [s.stock_uid, s]));
  for (const u of uids) {
    const s = byUid[u];
    if (!s) throw new ApiError(`ไม่พบรายการ ${u}`, 'NOT_FOUND');
    if (s.status !== STATUS.AVAILABLE && s.status !== STATUS.STOCKED) {
      throw new ApiError(`ถอนได้เฉพาะของในคลัง/รอขาย (${u} คือ ${s.status})`, 'CONFLICT');
    }
  }
  const ts = nowIso();
  const stmts = [];
  for (const u of uids) {
    stmts.push(
      env.DB.prepare("UPDATE stock_items SET status = 'WITHDRAWN', updated_at = ? WHERE stock_uid = ? AND supplier_id = ? AND status IN ('AVAILABLE', 'STOCKED')")
        .bind(ts, u, actor.user_id)
    );
    stmts.push(logStmt(env.DB, u, 'WITHDRAW', actor.user_id, 'Supplier ถอนของออก', ts));
  }
  await env.DB.batch(stmts);
  return { withdrawn: uids };
}

async function enqueueHandler(p, actor, env) {
  const uids = (Array.isArray(p.stock_uids) ? p.stock_uids : []).map(str).filter(Boolean);
  if (!uids.length) throw new ApiError('ไม่ได้ระบุรายการ');
  const { results } = await env.DB.prepare('SELECT stock_uid, item_id, custom_note, supplier_id, status FROM stock_items WHERE supplier_id = ?').bind(actor.user_id).all();
  const byUid = Object.fromEntries(results.map((s) => [s.stock_uid, s]));
  let first = null;
  for (const u of uids) {
    const s = byUid[u];
    if (!s) throw new ApiError(`ไม่พบรายการ ${u}`, 'NOT_FOUND');
    if (s.status !== STATUS.STOCKED) throw new ApiError(`${u} ไม่ได้อยู่ในคลัง (สถานะ ${s.status})`, 'CONFLICT');
    if (!first) first = s;
    else if (variantKey(s) !== variantKey(first)) throw new ApiError('ล็อตเดียวกันต้องเป็นไอเทมและรุ่นเดียวกัน');
  }
  const base = Date.now();
  const lot = newUid('LOT');
  const stmts = [];
  uids.forEach((u, i) => {
    const ts = new Date(base + i).toISOString();
    stmts.push(
      env.DB.prepare("UPDATE stock_items SET status = 'AVAILABLE', lot_id = ?, queued_at = ?, updated_at = ? WHERE stock_uid = ? AND status = 'STOCKED'")
        .bind(lot, ts, ts, u)
    );
    stmts.push(logStmt(env.DB, u, 'ADD', actor.user_id, `เข้าคิวขาย ล็อต ${lot} (${uids.length} ชิ้น = 1 คิว)`, ts));
  });
  await env.DB.batch(stmts);
  return { lot_id: lot, count: uids.length };
}

async function unqueueHandler(p, actor, env) {
  const uids = (Array.isArray(p.stock_uids) ? p.stock_uids : []).map(str).filter(Boolean);
  if (!uids.length) throw new ApiError('ไม่ได้ระบุรายการ');
  const { results } = await env.DB.prepare('SELECT stock_uid, supplier_id, status FROM stock_items WHERE supplier_id = ?').bind(actor.user_id).all();
  const byUid = Object.fromEntries(results.map((s) => [s.stock_uid, s]));
  for (const u of uids) {
    const s = byUid[u];
    if (!s) throw new ApiError(`ไม่พบรายการ ${u}`, 'NOT_FOUND');
    if (s.status !== STATUS.AVAILABLE) throw new ApiError(`${u} ไม่ได้อยู่ในคิว (สถานะ ${s.status})`, 'CONFLICT');
  }
  const ts = nowIso();
  const stmts = [];
  for (const u of uids) {
    stmts.push(
      env.DB.prepare("UPDATE stock_items SET status = 'STOCKED', lot_id = '', queued_at = '', updated_at = ? WHERE stock_uid = ? AND status = 'AVAILABLE'")
        .bind(ts, u)
    );
    stmts.push(logStmt(env.DB, u, 'WITHDRAW', actor.user_id, 'ออกจากคิว กลับเข้าคลัง', ts));
  }
  await env.DB.batch(stmts);
  return { unqueued: uids };
}

async function updateStockPriceHandler(p, actor, env) {
  const uids = (Array.isArray(p.stock_uids) ? p.stock_uids : [p.stock_uid]).map(str).filter(Boolean);
  if (!uids.length) throw new ApiError('ไม่ได้ระบุรายการ');
  const nextPrice = Number(p.price_cost);
  if (!Number.isFinite(nextPrice) || nextPrice < 0) throw new ApiError('ราคาต้องไม่ติดลบ');

  const isAdmin = actor.role === 'admin';
  const { results } = isAdmin
    ? await env.DB.prepare("SELECT stock_uid, supplier_id, status FROM stock_items WHERE status IN ('STOCKED', 'AVAILABLE')").all()
    : await env.DB.prepare('SELECT stock_uid, supplier_id, status FROM stock_items WHERE supplier_id = ?').bind(actor.user_id).all();
  const byUid = Object.fromEntries(results.map((s) => [s.stock_uid, s]));
  for (const u of uids) {
    const s = byUid[u];
    if (!s) throw new ApiError(`ไม่พบรายการ ${u}`, 'NOT_FOUND');
    if (s.status !== STATUS.STOCKED && s.status !== STATUS.AVAILABLE) {
      throw new ApiError(`แก้ราคาได้เฉพาะของในคลังหรือรอขาย (${u} คือ ${s.status})`, 'CONFLICT');
    }
  }
  const ts = nowIso();
  const stmts = uids.map((u) =>
    env.DB.prepare("UPDATE stock_items SET price_cost = ?, updated_at = ? WHERE stock_uid = ? AND status IN ('STOCKED', 'AVAILABLE')")
      .bind(nextPrice, ts, u)
  );
  stmts.push(logStmt(env.DB, uids[0], 'SET_PRICE', actor.user_id, `ตั้งราคาเป็น ฿${nextPrice} (${uids.length} ชิ้น)`, ts));
  await env.DB.batch(stmts);
  return { updated: uids.length, price_cost: nextPrice };
}

/* ---------- admin ---------- */
async function adminOverviewHandler(_p, _actor, env) {
  const [{ results: items }, { results: stock }, { results: users }] = await Promise.all([
    env.DB.prepare('SELECT * FROM master_items ORDER BY rowid ASC').all(),
    env.DB.prepare('SELECT item_id, supplier_id, status FROM stock_items').all(),
    env.DB.prepare('SELECT user_id, shop_name FROM users').all()
  ]);
  const shopMap = Object.fromEntries(users.map((u) => [u.user_id, u.shop_name]));
  const summary = {};
  for (const raw of items) {
    const it = formatItem(raw);
    summary[it.item_id] = {
      ...it,
      STOCKED: 0,
      AVAILABLE: 0,
      RESERVED: 0,
      SOLD: 0,
      WITHDRAWN: 0,
      suppliers: {}
    };
  }
  for (const s of stock) {
    const r = summary[s.item_id];
    if (!r) continue;
    r[s.status] = (r[s.status] || 0) + 1;
    if (s.status === STATUS.AVAILABLE) {
      const n = shopMap[s.supplier_id] || s.supplier_id;
      r.suppliers[n] = (r.suppliers[n] || 0) + 1;
    }
  }
  const rows = Object.values(summary);
  const availByServer = {};
  for (const r of rows) availByServer[r.server] = (availByServer[r.server] || 0) + r.AVAILABLE;
  const sum = (k) => rows.reduce((acc, r) => acc + r[k], 0);
  return {
    rows,
    available_by_server: availByServer,
    totals: { STOCKED: sum('STOCKED'), AVAILABLE: sum('AVAILABLE'), RESERVED: sum('RESERVED'), SOLD: sum('SOLD') }
  };
}

async function adminSupplierStockHandler(p, _actor, env) {
  const filterSup = str(p.supplier_id);
  const [{ results: users }, { results: items }, { results: stock }] = await Promise.all([
    env.DB.prepare('SELECT * FROM users ORDER BY rowid ASC').all(),
    env.DB.prepare('SELECT item_id, item_name, unit, base_price FROM master_items').all(),
    filterSup
      ? env.DB.prepare("SELECT * FROM stock_items WHERE status IN ('STOCKED', 'AVAILABLE') AND supplier_id = ? ORDER BY created_at ASC, rowid ASC").bind(filterSup).all()
      : env.DB.prepare("SELECT * FROM stock_items WHERE status IN ('STOCKED', 'AVAILABLE') ORDER BY created_at ASC, rowid ASC").all()
  ]);

  const activeUsers = users.map(publicUser).filter((u) => u.status === 'active');
  const userMap = Object.fromEntries(users.map((u) => [u.user_id, u.shop_name]));
  const itemMap = Object.fromEntries(items.map((i) => [i.item_id, i]));

  const map = new Map();
  for (const s of stock) {
    const price = Number(s.price_cost) || 0;
    const k = `${s.supplier_id}|${s.item_id}|${normNote(s.custom_note)}|${s.status}|${price}`;
    if (!map.has(k)) {
      const it = itemMap[s.item_id] || {};
      map.set(k, {
        key: k,
        supplier_id: s.supplier_id,
        shop_name: userMap[s.supplier_id] || s.supplier_id,
        item_id: s.item_id,
        item_name: it.item_name || s.item_id,
        unit: it.unit || defaultUnitForName(it.item_name || ''),
        base_price: Number(it.base_price) || 0,
        custom_note: s.custom_note || '',
        price_cost: price,
        status: s.status,
        count: 0,
        updated_at: s.updated_at || s.created_at
      });
    }
    const g = map.get(k);
    g.count++;
    if ((s.updated_at || '') > (g.updated_at || '')) g.updated_at = s.updated_at;
  }

  const groups = [...map.values()].sort(
    (a, b) =>
      (a.status === b.status ? 0 : a.status === STATUS.STOCKED ? -1 : 1) ||
      a.shop_name.localeCompare(b.shop_name, 'th') ||
      a.item_name.localeCompare(b.item_name, 'th') ||
      a.custom_note.localeCompare(b.custom_note, 'th') ||
      a.price_cost - b.price_cost
  );
  return { users: activeUsers, groups };
}

async function adminAddStockHandler(p, actor, env) {
  const targetUser = await env.DB.prepare('SELECT * FROM users WHERE user_id = ?').bind(str(p.supplier_id)).first();
  if (!targetUser) throw new ApiError('ไม่พบผู้ใช้', 'NOT_FOUND');
  const qty = Math.floor(Number(p.qty));
  if (!(qty >= 1) || qty > CONFIG.MAX_QTY_PER_ADD) throw new ApiError(`จำนวนต้องอยู่ระหว่าง 1-${CONFIG.MAX_QTY_PER_ADD}`);
  const cost = p.price_cost !== undefined && p.price_cost !== null && p.price_cost !== '' ? Number(p.price_cost) : 0;
  if (!Number.isFinite(cost) || cost < 0) throw new ApiError('ราคาต้องไม่ติดลบ');
  const item = await env.DB.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(str(p.item_id)).first();
  if (!item || !item.is_active) throw new ApiError('ไม่พบไอเทมหรือถูกปิดใช้งาน');

  const note = item.has_custom_option ? str(p.custom_note).slice(0, 500) : '';
  const enqueue = p.enqueue === true;
  const lot = enqueue ? newUid('LOT') : '';
  const base = Date.now();
  const stmts = [];

  for (let i = 0; i < qty; i++) {
    const ts = new Date(base + i).toISOString();
    const uid = newUid('STK');
    stmts.push(
      stockInsertStmt(env.DB, {
        stock_uid: uid,
        item_id: item.item_id,
        server: CONFIG.SERVER_NAME,
        supplier_id: targetUser.user_id,
        custom_note: note,
        price_cost: cost,
        status: enqueue ? STATUS.AVAILABLE : STATUS.STOCKED,
        created_at: ts,
        updated_at: ts,
        order_ref: '',
        lot_id: lot,
        queued_at: enqueue ? ts : ''
      })
    );
    stmts.push(
      logStmt(
        env.DB,
        uid,
        'ADD',
        actor.user_id,
        `Admin เพิ่มให้ ${targetUser.shop_name}${enqueue ? ' (เข้าคิว)' : ' (เข้าคลัง)'}${cost > 0 ? ` ฿${cost}` : ''} ${i + 1}/${qty}`,
        ts
      )
    );
  }
  await env.DB.batch(stmts);
  return { created: qty };
}

async function adminAdjustStockHandler(p, actor, env) {
  const targetUser = await env.DB.prepare('SELECT * FROM users WHERE user_id = ?').bind(str(p.supplier_id)).first();
  if (!targetUser) throw new ApiError('ไม่พบผู้ใช้', 'NOT_FOUND');
  const item = await env.DB.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(str(p.item_id)).first();
  if (!item) throw new ApiError('ไม่พบไอเทม', 'NOT_FOUND');
  const st = str(p.status).toUpperCase();
  if (st !== STATUS.STOCKED && st !== STATUS.AVAILABLE) throw new ApiError('ปรับได้เฉพาะ STOCKED หรือ AVAILABLE');

  const action = str(p.action);
  const noteNorm = normNote(p.custom_note);
  const note = item.has_custom_option ? str(p.custom_note).slice(0, 500) : '';
  const hasOldPrice = p.old_price_cost !== undefined && p.old_price_cost !== null && p.old_price_cost !== '';
  const oldPrice = hasOldPrice ? Number(p.old_price_cost) || 0 : null;
  const hasNextPrice = p.price_cost !== undefined && p.price_cost !== null && p.price_cost !== '';
  const nextPrice = hasNextPrice ? Number(p.price_cost) : null;
  if (hasNextPrice && (!Number.isFinite(nextPrice) || nextPrice < 0)) throw new ApiError('ราคาต้องไม่ติดลบ');

  const orderSql =
    st === STATUS.AVAILABLE
      ? 'ORDER BY (CASE WHEN queued_at != \'\' THEN queued_at ELSE created_at END) ASC, rowid ASC'
      : 'ORDER BY created_at ASC, rowid ASC';
  const { results } = await env.DB.prepare(
    `SELECT * FROM stock_items WHERE supplier_id = ? AND item_id = ? AND status = ? ${orderSql}`
  )
    .bind(targetUser.user_id, item.item_id, st)
    .all();
  const matches = results.filter(
    (s) => normNote(s.custom_note) === noteNorm && (oldPrice === null || (Number(s.price_cost) || 0) === oldPrice)
  );

  const now = nowIso();
  const stmts = [];

  if (action === 'set_price') {
    if (!hasNextPrice) throw new ApiError('ต้องระบุราคาที่ต้องการตั้ง');
    if (!matches.length) throw new ApiError('ไม่พบรายการที่ต้องการแก้ราคา', 'NOT_FOUND');
    for (const s of matches) {
      stmts.push(
        env.DB.prepare('UPDATE stock_items SET price_cost = ?, updated_at = ? WHERE stock_uid = ? AND status = ?')
          .bind(nextPrice, now, s.stock_uid, st)
      );
    }
    stmts.push(
      logStmt(
        env.DB,
        matches[0].stock_uid,
        'SET_PRICE',
        actor.user_id,
        `Admin ตั้งราคา ${targetUser.shop_name} (${item.item_name}${note ? ` ${note}` : ''}) เป็น ฿${nextPrice}`,
        now
      )
    );
    await env.DB.batch(stmts);
    return { updated: matches.length, price_cost: nextPrice };
  }

  const qty = Math.floor(Number(p.qty));

  if (action === 'set_qty') {
    if (!(qty >= 0)) throw new ApiError('จำนวนต้องไม่ติดลบ');
    const keepSlice = matches.slice(0, Math.min(qty, matches.length));
    const effectivePrice = hasNextPrice ? nextPrice : (Number(matches[0]?.price_cost) || 0);
    let priceUpdated = 0;

    if (hasNextPrice && keepSlice.length) {
      for (const s of keepSlice) {
        if ((Number(s.price_cost) || 0) !== nextPrice) {
          stmts.push(
            env.DB.prepare('UPDATE stock_items SET price_cost = ?, updated_at = ? WHERE stock_uid = ? AND status = ?')
              .bind(nextPrice, now, s.stock_uid, st)
          );
          priceUpdated++;
        }
      }
      if (priceUpdated > 0) {
        stmts.push(
          logStmt(
            env.DB,
            keepSlice[0].stock_uid,
            'SET_PRICE',
            actor.user_id,
            `Admin ตั้งราคา ${targetUser.shop_name} (${item.item_name}${note ? ` ${note}` : ''}) เป็น ฿${nextPrice}`,
            now
          )
        );
      }
    }

    if (qty > matches.length) {
      const diff = qty - matches.length;
      if (diff > CONFIG.MAX_QTY_PER_ADD) throw new ApiError(`เพิ่มต่อครั้งได้ไม่เกิน ${CONFIG.MAX_QTY_PER_ADD}`);
      const lot = st === STATUS.AVAILABLE ? newUid('LOT') : '';
      const base = Date.now();
      for (let i = 0; i < diff; i++) {
        const ts = new Date(base + i).toISOString();
        const uid = newUid('STK');
        stmts.push(
          stockInsertStmt(env.DB, {
            stock_uid: uid,
            item_id: item.item_id,
            server: CONFIG.SERVER_NAME,
            supplier_id: targetUser.user_id,
            custom_note: note,
            price_cost: effectivePrice,
            status: st,
            created_at: ts,
            updated_at: ts,
            order_ref: '',
            lot_id: lot,
            queued_at: st === STATUS.AVAILABLE ? ts : ''
          })
        );
        stmts.push(logStmt(env.DB, uid, 'ADD', actor.user_id, `Admin ปรับเพิ่มสต็อกให้ ${targetUser.shop_name}`, ts));
      }
      await env.DB.batch(stmts);
      return { added: diff, count: qty, price_updated: priceUpdated };
    }
    if (qty < matches.length) {
      const rem = matches.slice(qty);
      for (const s of rem) {
        stmts.push(
          env.DB.prepare("UPDATE stock_items SET status = 'WITHDRAWN', lot_id = '', queued_at = '', updated_at = ? WHERE stock_uid = ? AND status = ?")
            .bind(now, s.stock_uid, st)
        );
        stmts.push(logStmt(env.DB, s.stock_uid, 'WITHDRAW', actor.user_id, `Admin ปรับลดสต็อกของ ${targetUser.shop_name}`, now));
      }
      await env.DB.batch(stmts);
      return { removed: rem.length, count: qty, price_updated: priceUpdated };
    }
    if (stmts.length) {
      await env.DB.batch(stmts);
      return { unchanged: false, count: qty, price_updated: priceUpdated };
    }
    return { unchanged: true, count: qty };
  }

  if (!(qty >= 1) || qty > matches.length) throw new ApiError(`จำนวนไม่ถูกต้อง (มีอยู่ ${matches.length})`);
  if (action === 'enqueue') {
    if (st !== STATUS.STOCKED) throw new ApiError('นำเข้าคิวได้เฉพาะของในคลัง');
    const lotId = newUid('LOT');
    const b = Date.now();
    matches.slice(0, qty).forEach((s, idx) => {
      const t = new Date(b + idx).toISOString();
      stmts.push(
        env.DB.prepare("UPDATE stock_items SET status = 'AVAILABLE', lot_id = ?, queued_at = ?, updated_at = ? WHERE stock_uid = ? AND status = 'STOCKED'")
          .bind(lotId, t, t, s.stock_uid)
      );
      stmts.push(logStmt(env.DB, s.stock_uid, 'ADD', actor.user_id, `Admin นำเข้าคิวให้ ${targetUser.shop_name}`, t));
    });
  } else if (action === 'unqueue') {
    if (st !== STATUS.AVAILABLE) throw new ApiError('คืนคลังได้เฉพาะของในคิว');
    for (const s of matches.slice(-qty)) {
      stmts.push(
        env.DB.prepare("UPDATE stock_items SET status = 'STOCKED', lot_id = '', queued_at = '', updated_at = ? WHERE stock_uid = ? AND status = 'AVAILABLE'")
          .bind(now, s.stock_uid)
      );
      stmts.push(logStmt(env.DB, s.stock_uid, 'WITHDRAW', actor.user_id, `Admin คืนเข้าคลังให้ ${targetUser.shop_name}`, now));
    }
  } else if (action === 'withdraw') {
    for (const s of matches.slice(-qty)) {
      stmts.push(
        env.DB.prepare("UPDATE stock_items SET status = 'WITHDRAWN', lot_id = '', queued_at = '', updated_at = ? WHERE stock_uid = ? AND status = ?")
          .bind(now, s.stock_uid, st)
      );
      stmts.push(logStmt(env.DB, s.stock_uid, 'WITHDRAW', actor.user_id, `Admin ถอนสต็อกของ ${targetUser.shop_name}`, now));
    }
  } else {
    throw new ApiError('action ไม่ถูกต้อง');
  }
  await env.DB.batch(stmts);
  return { updated: qty };
}

async function fifoPreviewHandler(p, _actor, env) {
  const { _picked_raw, ...rest } = await buildPlan(env.DB, p, true);
  return rest;
}

async function fifoConfirmHandler(p, actor, env) {
  let orderRef = str(p.order_ref).slice(0, 80);
  const target = p.mark === 'SOLD' ? STATUS.SOLD : STATUS.RESERVED;
  const plan = await buildPlan(env.DB, p, false);
  if (plan.shortfall > 0) throw new ApiError(`สต็อกไม่พอ: มี ${plan.available} ต้องการ ${plan.qty}`, 'INSUFFICIENT');
  if (!orderRef) {
    orderRef = `${plan.item.item_name}${plan.variant ? ` ${plan.variant}` : ''} ${bangkokStamp()}`.slice(0, 80);
  }
  const ts = nowIso();
  const stmts = [];
  for (const s of plan._picked_raw) {
    stmts.push(
      env.DB.prepare("UPDATE stock_items SET status = ?, updated_at = ?, order_ref = ? WHERE stock_uid = ? AND status = 'AVAILABLE'")
        .bind(target, ts, orderRef, s.stock_uid)
    );
    stmts.push(
      logStmt(
        env.DB,
        s.stock_uid,
        target === STATUS.SOLD ? 'SOLD' : 'RESERVE',
        actor.user_id,
        `order ${orderRef}${plan.manual ? ' (เลือกเจาะจง)' : ` (FIFO คิว ${plan.picked.length} ชิ้น)`}`,
        ts
      )
    );
  }
  const results = await env.DB.batch(stmts);
  for (let i = 0; i < plan._picked_raw.length; i++) {
    if ((results[i * 2]?.meta?.changes || 0) !== 1) {
      throw new ApiError('สต็อกในคิวมีการเปลี่ยนแปลงพร้อมกัน กรุณาลองใหม่อีกครั้ง', 'CONFLICT');
    }
  }
  return { order_ref: orderRef, status: target, picked: plan.picked, by_supplier: plan.by_supplier };
}

async function queueBoardHandler(_p, _actor, env) {
  const [{ results: items }, { results: users }, { results: avail }, { results: resRows }] = await Promise.all([
    env.DB.prepare('SELECT * FROM master_items').all(),
    env.DB.prepare('SELECT user_id, shop_name FROM users').all(),
    env.DB.prepare(AVAILABLE_SQL).all(),
    env.DB.prepare("SELECT * FROM stock_items WHERE status = 'RESERVED' ORDER BY created_at ASC, rowid ASC").all()
  ]);

  const itemMap = Object.fromEntries(items.map((i) => [i.item_id, i]));
  const shopMap = Object.fromEntries(users.map((u) => [u.user_id, u.shop_name]));

  const queues = new Map();
  for (const s of avail) {
    const k = variantKey(s);
    const it = itemMap[s.item_id] || {};
    if (!queues.has(k)) {
      queues.set(k, {
        key: k,
        item_id: s.item_id,
        item_name: it.item_name || s.item_id,
        category: it.category || '',
        unit: it.unit || defaultUnitForName(it.item_name || ''),
        base_price: Number(it.base_price) || 0,
        has_custom_option: Boolean(it.has_custom_option),
        variant: s.custom_note || '',
        pieces: 0,
        lots: []
      });
    }
    const q = queues.get(k);
    const lid = lotOf(s);
    const lotPrice = Number(s.price_cost) || 0;
    let L = q.lots.find((x) => x.lot_id === lid);
    if (!L) {
      L = {
        lot_id: lid,
        supplier_id: s.supplier_id,
        shop_name: shopMap[s.supplier_id] || s.supplier_id,
        price_cost: lotPrice,
        count: 0,
        queued_at: s.queued_at || s.created_at,
        uids: []
      };
      q.lots.push(L);
    }
    if (lotPrice > 0 && !(L.price_cost > 0)) L.price_cost = lotPrice;
    L.count++;
    L.uids.push(s.stock_uid);
    q.pieces++;
  }

  const reserved = new Map();
  for (const s of resRows) {
    const k = `${s.order_ref}|${variantKey(s)}|${s.supplier_id}`;
    const it = itemMap[s.item_id] || {};
    if (!reserved.has(k)) {
      reserved.set(k, {
        key: k,
        order_ref: s.order_ref,
        item_name: it.item_name || s.item_id,
        variant: s.custom_note || '',
        shop_name: shopMap[s.supplier_id] || s.supplier_id,
        count: 0,
        uids: [],
        updated_at: s.updated_at
      });
    }
    const r = reserved.get(k);
    r.count++;
    r.uids.push(s.stock_uid);
  }
  return { queues: [...queues.values()], reserved: [...reserved.values()] };
}

async function queueMoveHandler(p, actor, env) {
  const lotId = str(p.lot_id);
  const dir = str(p.direction);
  const { results: avail } = await env.DB.prepare(AVAILABLE_SQL).all();
  const mine = avail.filter((s) => lotOf(s) === lotId);
  if (!mine.length) throw new ApiError('ไม่พบล็อตนี้ในคิว (อาจถูกขาย/ย้ายไปแล้ว)', 'CONFLICT');

  const key = variantKey(mine[0]);
  const lots = [];
  const idx = {};
  for (const s of avail.filter((x) => variantKey(x) === key)) {
    const l = lotOf(s);
    if (idx[l] === undefined) {
      idx[l] = lots.length;
      lots.push([]);
    }
    lots[idx[l]].push(s);
  }

  const i = idx[lotId];
  const writes = [];
  const t = (s) => Date.parse(s.queued_at || s.created_at);
  const place = (lot, start) => lot.forEach((s, k) => writes.push([s.stock_uid, new Date(start + k).toISOString()]));

  if (dir === 'up' || dir === 'down') {
    const a = dir === 'up' ? i - 1 : i;
    const b = a + 1;
    if (a < 0 || b >= lots.length) throw new ApiError('ย้ายต่อไม่ได้แล้ว');
    const t0 = t(lots[a][0]);
    place(lots[b], t0);
    place(lots[a], t0 + lots[b].length);
  } else if (dir === 'top') {
    if (i === 0) throw new ApiError('อยู่หัวคิวแล้ว');
    place(lots[i], t(lots[0][0]) - lots[i].length - 1);
  } else if (dir === 'bottom') {
    if (i === lots.length - 1) throw new ApiError('อยู่ท้ายคิวแล้ว');
    const last = lots[lots.length - 1];
    place(lots[i], Math.max(Date.now(), t(last[last.length - 1]) + 1));
  } else {
    throw new ApiError('direction ไม่ถูกต้อง');
  }

  const now = nowIso();
  const label = { up: 'ขึ้น 1 คิว', down: 'ลง 1 คิว', top: 'ไปหัวคิว', bottom: 'ไปท้ายคิว' }[dir];
  const stmts = writes.map(([uid, q]) =>
    env.DB.prepare("UPDATE stock_items SET queued_at = ?, updated_at = ? WHERE stock_uid = ? AND status = 'AVAILABLE'").bind(q, now, uid)
  );
  stmts.push(logStmt(env.DB, mine[0].stock_uid, 'ADD', actor.user_id, `Admin ย้ายล็อต ${lotId} ${label} (${mine.length} ชิ้น)`, now));
  await env.DB.batch(stmts);
  return { moved: lotId, direction: dir };
}

async function lotUpdateHandler(p, actor, env) {
  const lotId = str(p.lot_id);
  const keep = Math.floor(Number(p.keep));
  const { results: avail } = await env.DB.prepare(AVAILABLE_SQL).all();
  const pieces = avail.filter((s) => lotOf(s) === lotId);
  if (!pieces.length) throw new ApiError('ไม่พบล็อตนี้ในคิว (อาจถูกขาย/ย้ายไปแล้ว)', 'CONFLICT');
  if (!(keep >= 0) || keep >= pieces.length) throw new ApiError(`ลดจำนวนได้อย่างเดียว (0 - ${pieces.length - 1})`);

  const out = pieces.slice(keep);
  const now = nowIso();
  const stmts = [];
  for (const s of out) {
    stmts.push(
      env.DB.prepare("UPDATE stock_items SET status = 'STOCKED', lot_id = '', queued_at = '', updated_at = ? WHERE stock_uid = ? AND status = 'AVAILABLE'")
        .bind(now, s.stock_uid)
    );
    stmts.push(logStmt(env.DB, s.stock_uid, 'WITHDRAW', actor.user_id, `Admin นำออกจากคิว คืนคลังพ่อค้า (ล็อต ${lotId})`, now));
  }
  await env.DB.batch(stmts);
  return { returned: out.length, kept: keep };
}

async function orderListHandler(_p, _actor, env) {
  const [{ results: rows }, { results: items }, { results: users }] = await Promise.all([
    env.DB.prepare(
      "SELECT * FROM stock_items WHERE status = 'RESERVED' OR (status = 'SOLD' AND order_ref != '') ORDER BY created_at DESC, rowid DESC LIMIT 500"
    ).all(),
    env.DB.prepare('SELECT item_id, item_name FROM master_items').all(),
    env.DB.prepare('SELECT user_id, shop_name FROM users').all()
  ]);
  const itemMap = Object.fromEntries(items.map((i) => [i.item_id, i.item_name]));
  const shopMap = Object.fromEntries(users.map((u) => [u.user_id, u.shop_name]));
  return rows.map((s) => ({
    ...s,
    item_name: itemMap[s.item_id] || s.item_id,
    shop_name: shopMap[s.supplier_id] || s.supplier_id
  }));
}

async function orderUpdateHandler(p, actor, env) {
  const to = str(p.to);
  if (to !== STATUS.SOLD && to !== STATUS.AVAILABLE) throw new ApiError('สถานะปลายทางไม่ถูกต้อง');
  const uids = (Array.isArray(p.stock_uids) ? p.stock_uids : [p.stock_uid]).map(str).filter(Boolean);
  if (!uids.length) throw new ApiError('ไม่ได้ระบุรายการ');

  const { results: reserved } = await env.DB.prepare("SELECT stock_uid, order_ref FROM stock_items WHERE status = 'RESERVED'").all();
  const byUid = Object.fromEntries(reserved.map((s) => [s.stock_uid, s]));
  for (const u of uids) {
    if (!byUid[u]) throw new ApiError(`${u} ไม่ได้อยู่ในสถานะ RESERVED หรือไม่พบ`, 'CONFLICT');
  }

  const ts = nowIso();
  const stmts = [];
  for (const u of uids) {
    const ref = byUid[u].order_ref;
    if (to === STATUS.AVAILABLE) {
      stmts.push(
        env.DB.prepare("UPDATE stock_items SET status = 'AVAILABLE', order_ref = '', updated_at = ? WHERE stock_uid = ? AND status = 'RESERVED'")
          .bind(ts, u)
      );
      stmts.push(logStmt(env.DB, u, 'ADD', actor.user_id, `ยกเลิกจอง order ${ref} (คืนคิวเดิม)`, ts));
    } else {
      stmts.push(
        env.DB.prepare("UPDATE stock_items SET status = 'SOLD', updated_at = ? WHERE stock_uid = ? AND status = 'RESERVED'")
          .bind(ts, u)
      );
      stmts.push(logStmt(env.DB, u, 'SOLD', actor.user_id, `ยืนยันขาย order ${ref}`, ts));
    }
  }
  await env.DB.batch(stmts);
  return { updated: uids, status: to };
}

/* ---------- public storefront ---------- */
async function publicCatalogHandler(_p, _actor, env) {
  const [{ results: items }, { results: avail }, { results: media }, settings] = await Promise.all([
    env.DB.prepare('SELECT * FROM master_items WHERE is_active = 1 ORDER BY rowid ASC').all(),
    env.DB.prepare("SELECT item_id, custom_note, price_cost FROM stock_items WHERE status = 'AVAILABLE'").all(),
    env.DB.prepare('SELECT * FROM storefront_media WHERE is_active = 1 ORDER BY sort_order ASC, created_at DESC').all(),
    readSettings(env.DB)
  ]);

  const itemBaseMap = Object.fromEntries(items.map((it) => [it.item_id, Number(it.base_price) || 0]));

  const counts = {};
  const variantMaps = {};
  const itemPrices = {};
  for (const s of avail) {
    counts[s.item_id] = (counts[s.item_id] || 0) + 1;
    const basePrice = itemBaseMap[s.item_id] || 0;
    const effectivePrice = Number(s.price_cost) > 0 ? Number(s.price_cost) : basePrice;
    if (effectivePrice > 0) (itemPrices[s.item_id] ||= []).push(effectivePrice);

    const k = normNote(s.custom_note);
    const vmap = (variantMaps[s.item_id] ||= {});
    const v = (vmap[k] ||= { variant: s.custom_note || '', count: 0, _prices: [], _offers: {} });
    v.count++;
    if (effectivePrice > 0) v._prices.push(effectivePrice);

    const ok = String(effectivePrice);
    const o = (v._offers[ok] ||= { price: effectivePrice, count: 0 });
    o.count++;
  }

  const priceBounds = (arr, fallback = 0) => {
    if (!arr || !arr.length) return { min_price: fallback, max_price: fallback };
    return { min_price: Math.min(...arr), max_price: Math.max(...arr) };
  };

  const catalog = items.map((raw) => {
    const it = formatItem(raw);
    const vmap = variantMaps[it.item_id] || {};
    const list = Object.values(vmap).map(({ _prices, _offers, ...rest }) => {
      const offers = Object.values(_offers).sort((a, b) =>
        (a.price > 0 ? 0 : 1) - (b.price > 0 ? 0 : 1) || a.price - b.price || b.count - a.count
      );
      return { ...rest, ...priceBounds(_prices, it.base_price), offers };
    });
    list.sort((a, b) => b.count - a.count || (a.min_price || 1e12) - (b.min_price || 1e12) || a.variant.localeCompare(b.variant));

    const plainOffers = !it.has_custom_option
      ? list.flatMap((v) => v.offers).sort((a, b) =>
          (a.price > 0 ? 0 : 1) - (b.price > 0 ? 0 : 1) || a.price - b.price || b.count - a.count
        )
      : [];

    const bounds = priceBounds(itemPrices[it.item_id], it.base_price);
    return {
      ...it,
      ...bounds,
      available_count: counts[it.item_id] || 0,
      variants: it.has_custom_option ? list : [],
      offers: plainOffers
    };
  });

  return {
    settings,
    media: media.map((m) => ({ ...m, is_active: Boolean(m.is_active) })),
    items: catalog,
    stats: {
      total_available: avail.length,
      item_types_in_stock: catalog.filter((c) => c.available_count > 0).length,
      total_items: catalog.length,
      server: CONFIG.SERVER_NAME
    }
  };
}

/* ---------- admin: master items & media ---------- */
async function itemUpsertHandler(p, _actor, env) {
  const name = str(p.item_name).slice(0, 100);
  if (!name) throw new ApiError('ต้องระบุชื่อไอเทม');
  const category = str(p.category).slice(0, 50);
  const hasCustom = p.has_custom_option ? 1 : 0;
  const img = p.image_url !== undefined ? str(p.image_url) : null;
  const desc = p.description !== undefined ? str(p.description).slice(0, 300) : null;
  const unitVal = p.unit !== undefined ? str(p.unit).slice(0, 30) : null;
  const priceVal = p.base_price !== undefined ? Math.max(0, Number(p.base_price) || 0) : null;

  if (p.item_id) {
    const it = await env.DB.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(str(p.item_id)).first();
    if (!it) throw new ApiError('ไม่พบไอเทม', 'NOT_FOUND');
    if (it.has_custom_option && !hasCustom) {
      const live = await env.DB.prepare(
        "SELECT 1 FROM stock_items WHERE item_id = ? AND status IN ('AVAILABLE', 'RESERVED') AND trim(custom_note) != '' LIMIT 1"
      )
        .bind(it.item_id)
        .first();
      if (live) throw new ApiError('ยังมีสต็อกที่ระบุรุ่นอยู่ ปิดการแยกรุ่นไม่ได้ (ต้องขาย/ถอนของเหล่านั้นก่อน)');
    }
    const nextImg = img !== null ? img : it.image_url || '';
    const nextDesc = desc !== null ? desc : it.description || '';
    const nextUnit = unitVal !== null ? unitVal || defaultUnitForName(name) : it.unit || defaultUnitForName(name);
    const nextPrice = priceVal !== null ? priceVal : Number(it.base_price) || 0;

    await env.DB.prepare(
      'UPDATE master_items SET item_name = ?, category = ?, server = ?, has_custom_option = ?, image_url = ?, description = ?, unit = ?, base_price = ? WHERE item_id = ?'
    )
      .bind(name, category, CONFIG.SERVER_NAME, hasCustom, nextImg, nextDesc, nextUnit, nextPrice, it.item_id)
      .run();
    return formatItem(await env.DB.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(it.item_id).first());
  }

  const dup = await env.DB.prepare('SELECT 1 FROM master_items WHERE item_name = ? AND server = ?').bind(name, CONFIG.SERVER_NAME).first();
  if (dup) throw new ApiError('มีไอเทมนี้ในเกมนี้แล้ว', 'CONFLICT');

  const id = newUid('I');
  const nextUnit = unitVal || defaultUnitForName(name);
  await env.DB.prepare(
    'INSERT INTO master_items (item_id, item_name, category, server, has_custom_option, is_active, image_url, description, unit, base_price) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)'
  )
    .bind(id, name, category, CONFIG.SERVER_NAME, hasCustom, img || '', desc || '', nextUnit, priceVal || 0)
    .run();
  return formatItem(await env.DB.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(id).first());
}

async function itemToggleHandler(p, _actor, env) {
  const id = str(p.item_id);
  const it = await env.DB.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(id).first();
  if (!it) throw new ApiError('ไม่พบไอเทม', 'NOT_FOUND');
  await env.DB.prepare('UPDATE master_items SET is_active = ? WHERE item_id = ?').bind(p.is_active ? 1 : 0, id).run();
  return formatItem(await env.DB.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(id).first());
}

async function itemDeleteHandler(p, _actor, env) {
  const id = str(p.item_id);
  const it = await env.DB.prepare('SELECT * FROM master_items WHERE item_id = ?').bind(id).first();
  if (!it) throw new ApiError('ไม่พบไอเทม', 'NOT_FOUND');
  const live = await env.DB.prepare(
    "SELECT 1 FROM stock_items WHERE item_id = ? AND status IN ('STOCKED', 'AVAILABLE', 'RESERVED') LIMIT 1"
  )
    .bind(id)
    .first();
  if (live) throw new ApiError('ยังมีสต็อกของไอเทมนี้อยู่ (ในคลัง/รอขาย/ติดจอง) กรุณาถอนหรือปิดงานก่อนลบ', 'CONFLICT');
  await env.DB.prepare('DELETE FROM master_items WHERE item_id = ?').bind(id).run();
  return { deleted: id };
}

async function mediaListHandler(_p, _actor, env) {
  const { results } = await env.DB.prepare('SELECT * FROM storefront_media ORDER BY sort_order ASC, created_at DESC').all();
  return results.map((m) => ({ ...m, is_active: Boolean(m.is_active) }));
}

async function mediaUpsertHandler(p, _actor, env) {
  const title = str(p.title).slice(0, 120);
  if (!title) throw new ApiError('ต้องระบุหัวข้อรูปภาพ');
  const imageUrl = str(p.image_url);
  if (!imageUrl) throw new ApiError('กรุณาอัปโหลดรูปหรือใส่ลิงก์รูปภาพ');
  const caption = str(p.caption).slice(0, 240);
  const tag = str(p.tag).slice(0, 40);
  const sortOrder = Number.isFinite(Number(p.sort_order)) ? Number(p.sort_order) : 0;
  const isActive = p.is_active === undefined ? 1 : p.is_active ? 1 : 0;

  if (p.media_id) {
    const id = str(p.media_id);
    const existing = await env.DB.prepare('SELECT 1 FROM storefront_media WHERE media_id = ?').bind(id).first();
    if (!existing) throw new ApiError('ไม่พบรูปโชว์นี้', 'NOT_FOUND');
    await env.DB.prepare(
      'UPDATE storefront_media SET title = ?, caption = ?, tag = ?, image_url = ?, sort_order = ?, is_active = ? WHERE media_id = ?'
    )
      .bind(title, caption, tag, imageUrl, sortOrder, isActive, id)
      .run();
    const row = await env.DB.prepare('SELECT * FROM storefront_media WHERE media_id = ?').bind(id).first();
    return { ...row, is_active: Boolean(row.is_active) };
  }

  const id = newUid('M');
  const ts = nowIso();
  await env.DB.prepare(
    'INSERT INTO storefront_media (media_id, title, caption, tag, image_url, sort_order, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, title, caption, tag, imageUrl, sortOrder, isActive, ts)
    .run();
  const row = await env.DB.prepare('SELECT * FROM storefront_media WHERE media_id = ?').bind(id).first();
  return { ...row, is_active: Boolean(row.is_active) };
}

async function mediaDeleteHandler(p, _actor, env) {
  const id = str(p.media_id);
  const res = await env.DB.prepare('DELETE FROM storefront_media WHERE media_id = ?').bind(id).run();
  if (!res.meta?.changes) throw new ApiError('ไม่พบรูปโชว์นี้', 'NOT_FOUND');
  return { deleted: id };
}

async function storefrontSettingsSaveHandler(p, _actor, env) {
  const stmts = [];
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (p[k] === undefined) continue;
    const val = str(p[k]).slice(0, 300);
    stmts.push(
      env.DB.prepare(
        'INSERT INTO storefront_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      ).bind(k, val)
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  return readSettings(env.DB);
}

/* ---------- price board (ราคาตั้งตลาด): one JSON board per user ---------- */
const PB_MAX_SECTIONS = 30;
const PB_MAX_ITEMS = 100;

function sanitizePriceBoard(p) {
  const sections = (Array.isArray(p?.sections) ? p.sections : []).slice(0, PB_MAX_SECTIONS).map((s) => ({
    id: str(s?.id).slice(0, 40),
    title: str(s?.title).slice(0, 80),
    items: (Array.isArray(s?.items) ? s.items : []).slice(0, PB_MAX_ITEMS).map((it) => {
      const n = Number(it?.price);
      return {
        id: str(it?.id).slice(0, 40),
        name: str(it?.name).slice(0, 80),
        price: Number.isFinite(n) && n > 0 ? Math.min(Math.round(n * 100) / 100, 1e12) : null
      };
    })
  }));
  const o = p?.opts || {};
  const opts = {
    comma: o.comma === undefined ? true : Boolean(o.comma),
    bullet: str(o.bullet).slice(0, 4),
    header: str(o.header).slice(0, 300),
    footer: str(o.footer).slice(0, 300)
  };
  return { sections, opts };
}

async function priceBoardGetHandler(_p, actor, env) {
  const row = await env.DB.prepare('SELECT data, updated_at FROM price_boards WHERE user_id = ?').bind(actor.user_id).first();
  if (!row) return { sections: [], opts: null, updated_at: '' };
  let parsed = {};
  try { parsed = JSON.parse(row.data); } catch { /* corrupt row → treat as empty */ }
  const board = sanitizePriceBoard(parsed);
  return { sections: board.sections, opts: parsed?.opts ? board.opts : null, updated_at: row.updated_at };
}

async function priceBoardSaveHandler(p, actor, env) {
  const board = sanitizePriceBoard(p);
  const ts = nowIso();
  await env.DB.prepare(
    'INSERT INTO price_boards (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at'
  )
    .bind(actor.user_id, JSON.stringify(board), ts)
    .run();
  return { ...board, updated_at: ts };
}

async function priceShareGetHandler(_p, actor, env) {
  const row = await env.DB.prepare('SELECT share_code FROM price_shares WHERE user_id = ?').bind(actor.user_id).first();
  return { code: row?.share_code || '' };
}

async function priceShareSetHandler(p, actor, env) {
  if (!p.enabled) {
    await env.DB.prepare('DELETE FROM price_shares WHERE user_id = ?').bind(actor.user_id).run();
    return { code: '' };
  }
  const existing = await env.DB.prepare('SELECT share_code FROM price_shares WHERE user_id = ?').bind(actor.user_id).first();
  if (existing && !p.regenerate) return { code: existing.share_code };
  const code = crypto.randomUUID().replace(/-/g, ''); // 32 hex chars, unguessable
  await env.DB.prepare(
    'INSERT INTO price_shares (user_id, share_code, created_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET share_code = excluded.share_code, created_at = excluded.created_at'
  )
    .bind(actor.user_id, code, nowIso())
    .run();
  return { code };
}

/** Public, no login. Returns only the board content (never user_id / username / shop_name). */
async function pricePublicHandler(p, _actor, env) {
  const code = str(p.code);
  const notFound = new ApiError('ไม่พบหน้าราคานี้ หรือเจ้าของปิดการแสดงแล้ว', 'NOT_FOUND');
  if (!/^[a-f0-9]{32}$/.test(code)) throw notFound;
  const row = await env.DB.prepare(
    `SELECT b.data AS data, b.updated_at AS updated_at
       FROM price_shares s
       JOIN users u ON u.user_id = s.user_id AND u.status = 'active'
       LEFT JOIN price_boards b ON b.user_id = s.user_id
      WHERE s.share_code = ?`
  ).bind(code).first();
  if (!row) throw notFound;
  let parsed = {};
  try { parsed = JSON.parse(row.data || '{}'); } catch { /* corrupt row → empty */ }
  const board = sanitizePriceBoard(parsed);
  const sections = board.sections
    .map((s) => ({ ...s, items: s.items.filter((it) => it.name && it.price) }))
    .filter((s) => s.items.length);
  return { sections, opts: board.opts, updated_at: row.updated_at || '' };
}

/* ---------- admin: users & logs ---------- */
async function userListHandler(_p, _actor, env) {
  const { results } = await env.DB.prepare('SELECT * FROM users ORDER BY rowid ASC').all();
  return results.map(publicUser);
}

async function userCreateHandler(p, _actor, env) {
  const { pwSalt } = requireSecrets(env);
  const username = str(p.username).toLowerCase();
  if (!/^[a-z0-9_.-]{3,30}$/.test(username)) throw new ApiError('username: a-z 0-9 _ . - ยาว 3-30 ตัว');
  const password = str(p.password);
  if (password.length < 8) throw new ApiError('รหัสผ่านอย่างน้อย 8 ตัวอักษร');
  const shop = str(p.shop_name).slice(0, 80);
  if (!shop) throw new ApiError('ต้องระบุชื่อร้าน/ผู้ฝากขาย');
  const role = p.role === 'admin' ? 'admin' : 'supplier';

  const dup = await env.DB.prepare('SELECT 1 FROM users WHERE lower(username) = ?').bind(username).first();
  if (dup) throw new ApiError('username นี้ถูกใช้แล้ว', 'CONFLICT');

  const id = newUid('U');
  const ts = nowIso();
  const hash = await hashPassword(password, pwSalt);
  await env.DB.prepare(
    'INSERT INTO users (user_id, username, password_hash, shop_name, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(id, username, hash, shop, role, 'active', ts)
    .run();
  return publicUser(await env.DB.prepare('SELECT * FROM users WHERE user_id = ?').bind(id).first());
}

async function userUpdateHandler(p, actor, env) {
  const { pwSalt } = requireSecrets(env);
  const id = str(p.user_id);
  const u = await env.DB.prepare('SELECT * FROM users WHERE user_id = ?').bind(id).first();
  if (!u) throw new ApiError('ไม่พบผู้ใช้', 'NOT_FOUND');

  let status = u.status;
  if (p.status) {
    if (!['active', 'suspended'].includes(p.status)) throw new ApiError('status ไม่ถูกต้อง');
    if (u.user_id === actor.user_id && p.status !== 'active') throw new ApiError('ระงับบัญชีตัวเองไม่ได้');
    status = p.status;
  }
  const shopName = p.shop_name ? str(p.shop_name).slice(0, 80) : u.shop_name;
  let pwHash = u.password_hash;
  if (p.new_password) {
    if (str(p.new_password).length < 8) throw new ApiError('รหัสผ่านอย่างน้อย 8 ตัวอักษร');
    pwHash = await hashPassword(str(p.new_password), pwSalt);
  }
  await env.DB.prepare('UPDATE users SET status = ?, shop_name = ?, password_hash = ? WHERE user_id = ?')
    .bind(status, shopName, pwHash, id)
    .run();
  return publicUser(await env.DB.prepare('SELECT * FROM users WHERE user_id = ?').bind(id).first());
}

async function logsListHandler(p, _actor, env) {
  const limit = Math.min(Math.max(1, Number(p.limit) || 200), 1000);
  const [{ results: logs }, { results: users }] = await Promise.all([
    env.DB.prepare('SELECT * FROM queue_logs ORDER BY timestamp DESC, rowid DESC LIMIT ?').bind(limit).all(),
    env.DB.prepare('SELECT user_id, username FROM users').all()
  ]);
  const userMap = Object.fromEntries(users.map((u) => [u.user_id, u.username]));
  return logs.map((l) => ({ ...l, actor_name: userMap[l.actor_id] || l.actor_id }));
}
