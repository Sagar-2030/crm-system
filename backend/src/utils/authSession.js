const { randomBytes, createHash } = require('crypto');
const { connectDB } = require('../config/db');

const SESSION_COOKIE = 'crm_session';
const CSRF_COOKIE = 'crm_csrf';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const cookieOptions = (httpOnly, maxAge) => ({
  httpOnly,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge,
});

async function createSession(user, organizationId, res) {
  const rawSession = randomBytes(32).toString('base64url');
  const csrf = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const db = await connectDB();
  await db.query('INSERT INTO auth_sessions (id,user_id,token_hash,csrf_hash,active_organization_id,token_version,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [randomBytes(16).toString('hex'), user._id, hash(rawSession), hash(csrf), organizationId, user.tokenVersion || 0, expiresAt]);
  res.cookie(SESSION_COOKIE, rawSession, cookieOptions(true, SESSION_TTL_MS));
  res.cookie(CSRF_COOKIE, csrf, cookieOptions(false, SESSION_TTL_MS));
  return { csrf, expiresAt };
}

async function rotateSession(user, organizationId, previousSessionId, res) {
  const rawSession = randomBytes(32).toString('base64url');
  const csrf = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const db = await connectDB();
  await db.transaction(async () => {
    if (previousSessionId) await db.query("UPDATE auth_sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=$1 AND revoked_at IS NULL", [previousSessionId]);
    await db.query('INSERT INTO auth_sessions (id,user_id,token_hash,csrf_hash,active_organization_id,token_version,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [randomBytes(16).toString('hex'), user._id, hash(rawSession), hash(csrf), organizationId, user.tokenVersion || 0, expiresAt]);
  });
  res.cookie(SESSION_COOKIE, rawSession, cookieOptions(true, SESSION_TTL_MS));
  res.cookie(CSRF_COOKIE, csrf, cookieOptions(false, SESSION_TTL_MS));
  return { csrf, expiresAt };
}

function clearSessionCookies(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions(true));
  res.clearCookie(CSRF_COOKIE, cookieOptions(false));
}

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0 || part.slice(0, index).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return null; }
  }
  return null;
}

module.exports = { SESSION_COOKIE, CSRF_COOKIE, SESSION_TTL_MS, hash, createSession, rotateSession, clearSessionCookies, readCookie };
