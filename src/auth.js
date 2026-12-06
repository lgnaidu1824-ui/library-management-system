// Password hashing (PBKDF2-SHA256) and login tokens (JWT, HS256) with Node's built-in crypto module
const crypto = require('crypto');

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const TOKEN_HOURS = 8;
const ITERATIONS = 60000;

async function hashPassword(password) {
  const salt = crypto.randomBytes(8).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256').toString('hex');
  return `pbkdf2$${ITERATIONS}$${salt}$${hash}`;
}

async function verifyPassword(password, stored) {
  const [scheme, iter, salt, hash] = String(stored).split('$');
  if (scheme !== 'pbkdf2' || !salt || !hash) return false;
  const test = crypto.pbkdf2Sync(password, salt, Number(iter), 32, 'sha256');
  const known = Buffer.from(hash, 'hex');
  return known.length === test.length && crypto.timingSafeEqual(known, test);
}

const b64 = s => Buffer.from(s).toString('base64url');

async function sign(user) {
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + TOKEN_HOURS * 3600 }));
  const sig = crypto.createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

async function verify(token) {
  const [header, body, sig] = String(token).split('.');
  if (!header || !body || !sig) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const p = JSON.parse(Buffer.from(body, 'base64url').toString());
  if (!(p.exp > Date.now() / 1000)) return null;
  return { role: p.role, id: p.id, name: p.name };
}

module.exports = { hashPassword, verifyPassword, sign, verify };
