const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { hash } = require('../src/utils/authSession');

let tempRoot;
let server;
let baseUrl;
let ownerId;
let ownerCookie;
const bootstrapSecret = 'password-reset-test-bootstrap-secret-32';
const ownerPassword = 'Password-Reset-Owner1';

async function post(pathname, body) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { response, data: await response.json() };
}

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-password-reset-'));
  process.env.SQLITE_DB_PATH = path.join(tempRoot, 'reset.sqlite');
  process.env.NODE_ENV = 'test';
  process.env.CLIENT_ORIGIN = 'http://localhost:5173';
  process.env.ALLOW_LEGACY_BEARER = 'false';
  process.env.BOOTSTRAP_SECRET = bootstrapSecret;
  const app = require('../server');
  server = app.listen(0);
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const bootstrap = await post('/auth/bootstrap', {
    name: 'Reset Owner',
    email: 'reset-owner@example.test',
    password: ownerPassword,
    organizationName: 'Reset workspace',
    bootstrapSecret,
  });
  assert.equal(bootstrap.response.status, 201);
  ownerId = bootstrap.data.user._id;
  const cookies = bootstrap.response.headers.get('set-cookie') || '';
  const session = cookies.match(/crm_session=([^;,]+)/)?.[1];
  const csrf = cookies.match(/crm_csrf=([^;,]+)/)?.[1];
  assert.ok(session && csrf);
  ownerCookie = `crm_session=${session}; crm_csrf=${csrf}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (tempRoot) {
    const resolvedRoot = path.resolve(tempRoot);
    const relative = path.relative(path.resolve(os.tmpdir()), resolvedRoot);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) fs.rmSync(resolvedRoot, { recursive: true, force: true });
  }
});

test('password reset requests require SMTP and do not reveal whether an account exists', async () => {
  const smtpNames = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'];
  const previous = Object.fromEntries(smtpNames.map((name) => [name, process.env[name]]));
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'development';
    smtpNames.forEach((name) => { delete process.env[name]; });
    const knownWithoutSmtp = await post('/auth/forgot-password', { email: 'reset-owner@example.test' });
    const unknownWithoutSmtp = await post('/auth/forgot-password', { email: 'missing@example.test' });
    assert.equal(knownWithoutSmtp.response.status, 503);
    assert.deepEqual(knownWithoutSmtp.data, unknownWithoutSmtp.data);
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    smtpNames.forEach((name) => {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    });
  }

  const known = await post('/auth/forgot-password', { email: ' RESET-OWNER@example.test ' });
  const unknown = await post('/auth/forgot-password', { email: 'missing@example.test' });
  assert.equal(known.response.status, 202);
  assert.equal(unknown.response.status, 202);
  assert.deepEqual(known.data, unknown.data);

  const { connectDB } = require('../src/config/db');
  const db = await connectDB();
  const rows = await db.query('SELECT token_hash,used_at FROM password_reset_tokens WHERE user_id=$1', [ownerId]);
  assert.equal(rows.rows.length, 1);
  assert.match(rows.rows[0].token_hash, /^[a-f0-9]{64}$/);
  assert.equal(rows.rows[0].used_at, null);
});

test('password reset tokens expire, are single-use, and revoke prior sessions', async () => {
  const { connectDB } = require('../src/config/db');
  const db = await connectDB();
  const validToken = 'known-password-reset-token-for-testing';
  const expiredToken = 'expired-password-reset-token-for-testing';
  await db.query(
    'INSERT INTO password_reset_tokens (id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,$4)',
    ['valid-reset-token', ownerId, hash(validToken), new Date(Date.now() + 60 * 60 * 1000).toISOString()],
  );
  await db.query(
    'INSERT INTO password_reset_tokens (id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,$4)',
    ['expired-reset-token', ownerId, hash(expiredToken), new Date(Date.now() - 1000).toISOString()],
  );

  const shortPassword = await post('/auth/reset-password', { token: validToken, password: 'short' });
  assert.equal(shortPassword.response.status, 400);
  assert.equal((await post('/auth/reset-password', { token: expiredToken, password: 'Password-Reset-New1' })).response.status, 400);

  const updated = await post('/auth/reset-password', { token: validToken, password: 'Password-Reset-New1' });
  assert.equal(updated.response.status, 200);
  assert.match(updated.data.message, /Sign in with your new password/);
  assert.equal((await post('/auth/reset-password', { token: validToken, password: 'Password-Reset-New2' })).response.status, 400);

  const oldSession = await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: ownerCookie } });
  assert.equal(oldSession.status, 401);

  const oldLogin = await post('/auth/login', { identifier: 'reset-owner@example.test', password: ownerPassword });
  assert.equal(oldLogin.response.status, 401);
  const newLogin = await post('/auth/login', { identifier: 'reset-owner@example.test', password: 'Password-Reset-New1' });
  assert.equal(newLogin.response.status, 200);

  const tokens = await db.query('SELECT used_at FROM password_reset_tokens WHERE user_id=$1', [ownerId]);
  assert.ok(tokens.rows.every((row) => row.used_at));
});
