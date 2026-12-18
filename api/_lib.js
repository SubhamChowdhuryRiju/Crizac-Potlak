// Shared helpers for the API routes. Files starting with "_" are not exposed as routes on Vercel.
const crypto = require('crypto');

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_CRIZAC_POTLACKSUPABASE_URL;
// Prefer the service role key: it lets the server read the tables while Row Level Security
// keeps them closed to the public anon key.
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_CRIZAC_POTLACKSUPABASE_ANON_KEY;

const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto.createHash('sha256').update(`${ADMIN_PASSWORD}|${SUPABASE_KEY}`).digest('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- Supabase (PostgREST) ----------
async function db(method, path, body, prefer) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new HttpError(500, 'Server is missing Supabase settings (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).');
  }
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;

  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (data && data.code === '23505') throw new HttpError(409, 'That already exists.');
    throw new HttpError(500, (data && data.message) || `Database error (${res.status})`);
  }
  return data;
}

// ---------- Passwords ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

const WORDS = [
  'mango', 'pepper', 'masala', 'paneer', 'biryani', 'samosa', 'chutney', 'lassi', 'tikka', 'pulao',
  'jalebi', 'pakora', 'momo', 'kebab', 'halwa', 'rasgulla', 'dosa', 'idli', 'naan', 'korma',
  'ginger', 'saffron', 'cumin', 'tamarind', 'coconut', 'mint', 'lemon', 'curry', 'kulfi', 'raita',
];

function generatePassword() {
  const word = WORDS[crypto.randomInt(WORDS.length)];
  const digits = String(crypto.randomInt(1000, 10000));
  const extra = crypto.randomBytes(2).toString('hex');
  return `${word}-${digits}-${extra}`;
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// ---------- Session tokens ----------
function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function sign(payload) {
  const body = b64url(JSON.stringify({ ...payload, exp: Date.now() + TOKEN_TTL_MS }));
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function getSession(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  return verifyToken(token);
}

function requireRole(req, ...roles) {
  const session = getSession(req);
  if (!session || !roles.includes(session.role)) throw new HttpError(401, 'Please log in again.');
  return session;
}

// The organiser also brings food, so the admin gets a members row of their own.
// It has no usable password: the admin always logs in with ADMIN_USERNAME / ADMIN_PASSWORD.
function adminUsername() {
  return String(ADMIN_USERNAME || 'admin').toLowerCase();
}

async function ensureAdminMember() {
  const username = adminUsername();
  const rows = await db('GET', `members?select=id,name&username=eq.${encodeURIComponent(username)}`);
  if (rows && rows.length) return rows[0];
  const name = process.env.ADMIN_NAME || username.split('@')[0];
  const created = await db(
    'POST',
    'members',
    { name, username, password_hash: '!admin' },
    'return=representation'
  );
  return created[0];
}

// ---------- Request helpers ----------
function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body) {
    try {
      return JSON.parse(req.body);
    } catch {
      throw new HttpError(400, 'Invalid JSON body.');
    }
  }
  return {};
}

function handler(routes) {
  return async function route(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const fn = routes[req.method];
    if (!fn) return res.status(405).json({ error: 'Method not allowed' });
    try {
      const result = await fn(req, res);
      if (!res.headersSent) res.status(200).json(result === undefined ? { ok: true } : result);
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) console.error(err);
      res.status(status).json({ error: err.message || 'Something went wrong' });
    }
  };
}

module.exports = {
  ADMIN_USERNAME,
  ADMIN_PASSWORD,
  HttpError,
  db,
  hashPassword,
  verifyPassword,
  generatePassword,
  safeEqual,
  sign,
  getSession,
  requireRole,
  adminUsername,
  ensureAdminMember,
  readBody,
  handler,
};
