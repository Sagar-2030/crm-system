const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');

let tempRoot;
let server;
let baseUrl;
const bootstrapSecret = 'phase8-fresh-database-bootstrap-secret-32';

before(async () => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-phase8-bootstrap-'));
  process.env.SQLITE_DB_PATH = path.join(tempRoot, 'fresh.sqlite');
  process.env.NODE_ENV = 'production';
  process.env.ALLOW_LEGACY_BEARER = 'false';
  delete process.env.BOOTSTRAP_SECRET;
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

test('one-time bootstrap creates the first organization owner and then closes', async () => {
  const submit = async (body) => {
    const response = await fetch(`${baseUrl}/auth/bootstrap`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { response, data: await response.json() };
  };
  const userInput = { name: 'First Owner', email: 'first.owner@example.test', password: 'First-Owner-Password1', organizationName: 'First workspace' };
  assert.equal((await submit({ ...userInput, bootstrapSecret })).response.status, 404, 'bootstrap is hidden until an environment secret is configured');
  process.env.BOOTSTRAP_SECRET = bootstrapSecret;
  const result = await submit({ ...userInput, bootstrapSecret });
  assert.equal(result.response.status, 201, JSON.stringify(result.data));
  assert.equal(result.data.user.organizationRole, 'owner');
  assert.equal(result.data.activeOrganization.name, 'First workspace');
  assert.equal(Object.hasOwn(result.data, 'token'), false);
  const cookies = result.response.headers.get('set-cookie') || '';
  assert.match(cookies, /crm_session=[^;,]+/);
  assert.match(cookies, /HttpOnly/);
  assert.match(cookies, /Secure/);

  const second = await submit({ ...userInput, name: 'Second Owner', email: 'second.owner@example.test', bootstrapSecret });
  assert.equal(second.response.status, 409);
  const { connectDB } = require('../src/config/db');
  const db = await connectDB();
  assert.equal((await db.query('SELECT COUNT(*) AS count FROM users')).rows[0].count, 1);
  assert.equal((await db.query("SELECT COUNT(*) AS count FROM organization_memberships WHERE role='owner'")).rows[0].count, 1);
  assert.ok((await db.query('SELECT id FROM pipelines WHERE organization_id=$1', [result.data.activeOrganization._id])).rows.length);
});
