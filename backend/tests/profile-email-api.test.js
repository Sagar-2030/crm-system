const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');

let tempRoot;
let server;
let baseUrl;
const bootstrapSecret = 'profile-email-test-bootstrap-secret-32';
const ownerPassword = 'Profile-Email-Owner1';

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-profile-email-'));
  process.env.SQLITE_DB_PATH = path.join(tempRoot, 'profile.sqlite');
  process.env.NODE_ENV = 'production';
  process.env.ALLOW_LEGACY_BEARER = 'false';
  process.env.BOOTSTRAP_SECRET = bootstrapSecret;
  const app = require('../server');
  server = app.listen(0);
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (tempRoot) {
    const resolvedRoot = path.resolve(tempRoot);
    const relative = path.relative(path.resolve(os.tmpdir()), resolvedRoot);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) fs.rmSync(resolvedRoot, { recursive: true, force: true });
  }
});

test('email changes require the current password and a valid, unused address', async () => {
  const bootstrap = await fetch(`${baseUrl}/auth/bootstrap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Profile Owner',
      email: 'owner@example.test',
      password: ownerPassword,
      organizationName: 'Profile workspace',
      bootstrapSecret,
    }),
  });
  assert.equal(bootstrap.status, 201);
  const bootstrapCookies = bootstrap.headers.get('set-cookie') || '';
  const session = bootstrapCookies.match(/crm_session=([^;,]+)/)?.[1];
  const csrfEncoded = bootstrapCookies.match(/crm_csrf=([^;,]+)/)?.[1];
  assert.ok(session && csrfEncoded);
  const cookie = `crm_session=${session}; crm_csrf=${csrfEncoded}`;
  const headers = {
    Cookie: cookie,
    'X-CSRF-Token': decodeURIComponent(csrfEncoded),
    'Content-Type': 'application/json',
  };
  const update = (body) => fetch(`${baseUrl}/auth/profile`, { method: 'PATCH', headers, body: JSON.stringify({ name: 'Profile Owner', ...body }) });

  const User = require('../src/models/User');
  await User.create({ name: 'Existing member', email: 'taken@example.test', password: 'Existing-Member1' });
  assert.equal((await update({ email: 'not-an-email', currentPassword: ownerPassword })).status, 400);
  assert.equal((await update({ email: 'new@example.test', currentPassword: 'incorrect-password' })).status, 401);
  assert.equal((await update({ email: 'taken@example.test', currentPassword: ownerPassword })).status, 409);

  const changed = await update({ email: '  New.Owner@Example.Test ', currentPassword: ownerPassword });
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).user.email, 'new.owner@example.test');

  const me = await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: cookie } });
  assert.equal((await me.json()).user.email, 'new.owner@example.test');

  const oldLogin = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'owner@example.test', password: ownerPassword }),
  });
  assert.equal(oldLogin.status, 401);
  const newLogin = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'new.owner@example.test', password: ownerPassword }),
  });
  assert.equal(newLogin.status, 200);
});
