const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const bcrypt = require('bcryptjs');
const initSqlJs = require('sql.js');
const jwt = require('jsonwebtoken');
const LEGACY_ORGANIZATION_ID = '80000000-0000-4000-8000-000000000001';

const managerId = '11111111-1111-4111-8111-111111111111';
const legacyLeadId = '22222222-2222-4222-8222-222222222222';
const legacyContactId = '33333333-3333-4333-8333-333333333333';
const legacyTaskId = '44444444-4444-4444-8444-444444444444';
let tempRoot;
let server;
let baseUrl;
let managerToken;
let agentToken;
let agentId;
let defaultPipeline;
let defaultStages;
let db;
const originalNodeEnv = process.env.NODE_ENV;

async function createLegacyDatabase(file) {
  const SQL = await initSqlJs();
  db = new SQL.Database();
  db.run('PRAGMA foreign_keys = ON');
  db.run(`CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, username TEXT UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'agent', department TEXT NOT NULL DEFAULT 'Sales', job_title TEXT NOT NULL DEFAULT 'Sales representative', monthly_sales_target REAL NOT NULL DEFAULT 0, token_version INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  db.run(`CREATE TABLE leads (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, phone TEXT, organization TEXT, source TEXT NOT NULL DEFAULT 'Other', stage TEXT NOT NULL DEFAULT 'New', deal_value REAL NOT NULL DEFAULT 0, probability REAL NOT NULL DEFAULT 20, expected_close_date TEXT, priority TEXT NOT NULL DEFAULT 'Medium', converted_at TEXT, assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL, created_by TEXT NOT NULL REFERENCES users(id), notes TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  db.run(`CREATE TABLE contacts (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, phone TEXT, organization TEXT, category TEXT NOT NULL DEFAULT 'Customer', status TEXT NOT NULL DEFAULT 'Active', industry TEXT, lifetime_value REAL NOT NULL DEFAULT 0, monthly_recurring_revenue REAL NOT NULL DEFAULT 0, tags TEXT NOT NULL DEFAULT '[]', notes TEXT, assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL, lead TEXT REFERENCES leads(id) ON DELETE SET NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  db.run(`CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, type TEXT NOT NULL DEFAULT 'Follow-up', due_date TEXT NOT NULL, assigned_to TEXT NOT NULL REFERENCES users(id), lead TEXT REFERENCES leads(id) ON DELETE SET NULL, priority TEXT NOT NULL DEFAULT 'Medium', status TEXT NOT NULL DEFAULT 'Pending', created_by TEXT NOT NULL REFERENCES users(id), completed_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  db.run(`CREATE TABLE workspace_settings (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE DEFAULT 'workspace', company_name TEXT NOT NULL, website TEXT NOT NULL DEFAULT '', support_email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'USD', timezone TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  const now = new Date().toISOString();
  const password = await bcrypt.hash('Phase5-Password1', 4);
  db.run('INSERT INTO users (id,name,email,username,password,role,is_active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [managerId, 'Legacy Workspace Admin', 'owner.phase5@gmail.com', 'owner.phase5@gmail.com', password, 'superadmin', 1, now, now]);
  db.run('INSERT INTO leads (id,name,email,organization,source,stage,deal_value,probability,assigned_to,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [legacyLeadId, 'Preserved legacy lead', 'legacy.lead@example.test', 'Legacy Co', 'Referral', 'Qualified', 1250, 40, managerId, managerId, now, now]);
  db.run('INSERT INTO contacts (id,name,email,organization,category,status,tags,lead,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [legacyContactId, 'Preserved legacy contact', 'legacy.contact@example.test', 'Legacy Co', 'Customer', 'Active', '[]', legacyLeadId, managerId, now, now]);
  db.run('INSERT INTO tasks (id,title,due_date,assigned_to,lead,priority,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [legacyTaskId, 'Preserved legacy task', new Date(Date.now() + 86400000).toISOString(), managerId, legacyLeadId, 'Medium', 'Pending', managerId, now, now]);
  db.run('INSERT INTO workspace_settings (id,key,company_name,website,support_email,phone,address,currency,timezone) VALUES (?,?,?,?,?,?,?,?,?)', ['55555555-5555-4555-8555-555555555555', 'workspace', 'Legacy CRM Workspace', 'https://legacy.example.test', 'support@legacy.example.test', '+1 555 0100', 'Legacy office address', 'INR', 'Asia/Kolkata']);
  fs.writeFileSync(file, Buffer.from(db.export()));
  db.close();
  db = null;
}

async function call(method, route, token, body, organizationId) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(organizationId ? { 'X-Organization-Id': organizationId } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, data: await response.json() };
}

function expectStatus(result, status) {
  assert.equal(result.status, status, `${result.status} ${JSON.stringify(result.data)}`);
}

before(async () => {
  process.env.NODE_ENV = 'test';
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'crm-phase5-'));
  process.env.JWT_SECRET = 'phase5-temporary-test-secret-at-least-32-characters';
  process.env.ALLOW_LEGACY_BEARER = 'true';
  process.env.SQLITE_DB_PATH = path.join(tempRoot, 'legacy-crm.sqlite');
  await createLegacyDatabase(process.env.SQLITE_DB_PATH);
  const { connectDB } = require('../src/config/db');
  await connectDB();
  const app = require('../server');
  server = app.listen(0);
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = await call('POST', '/auth/login', null, { identifier: 'owner.phase5@gmail.com', password: 'Phase5-Password1' });
  expectStatus(login, 200);
  managerToken = jwt.sign({ id: login.data.user._id, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const User = require('../src/models/User');
  const OrganizationMembership = require('../src/models/OrganizationMembership');
  const agent = await User.create({ name: 'Phase Five Agent', email: 'agent.phase5@gmail.com', password: 'Phase5-Agent1', role: 'agent' });
  await OrganizationMembership.create({ organization: LEGACY_ORGANIZATION_ID, user: agent._id, role: 'sales_rep', status: 'active', invitedBy: managerId });
  agentId = agent._id;
  agentToken = jwt.sign({ id: agent._id, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (tempRoot) {
    const resolvedRoot = path.resolve(tempRoot);
    const relative = path.relative(path.resolve(os.tmpdir()), resolvedRoot);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) fs.rmSync(resolvedRoot, { recursive: true, force: true });
  }
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test('Phase 10 workflow execution and scoped developer keys use real CRM data', async () => {
  const workflow = await call('POST', '/automation/workflows', managerToken, {
    name: 'New lead follow-up',
    definition: { trigger: 'lead.created', conditionLogic: 'and', conditions: [{ field: 'source', operator: 'eq', value: 'Referral' }], actions: [{ type: 'create_task', title: 'Contact new referral' }] },
    }, LEGACY_ORGANIZATION_ID);
  expectStatus(workflow, 201);
  const workflowId = workflow.data.workflow.id;
  expectStatus(await call('PATCH', `/automation/workflows/${workflowId}/active`, managerToken, { active: true }, LEGACY_ORGANIZATION_ID), 200);
  expectStatus(await call('POST', '/leads', managerToken, { name: 'Phase 10 referral', source: 'Referral' }, LEGACY_ORGANIZATION_ID), 201);
  const { connectDB } = require('../src/config/db');
  const connection = await connectDB();
  const task = await connection.query("SELECT id FROM tasks WHERE organization_id=$1 AND title='Contact new referral' LIMIT 1", [LEGACY_ORGANIZATION_ID]);
  assert.equal(task.rows.length, 1);
  const executions = await call('GET', '/automation/executions', managerToken, undefined, LEGACY_ORGANIZATION_ID);
  assert.ok(executions.data.executions.some((entry) => entry.workflow_id === workflowId && entry.status === 'succeeded'));
  const createdKey = await call('POST', '/automation/api-keys', managerToken, { name: 'Test key', scopes: ['leads:read'] }, LEGACY_ORGANIZATION_ID);
  expectStatus(createdKey, 201);
  const rawKey = createdKey.data.key.secret;
  const publicResponse = await fetch(`${baseUrl}/v1/leads?page=1&limit=10`, { headers: { Authorization: `Bearer ${rawKey}` } });
  assert.equal(publicResponse.status, 200);
  const payload = await publicResponse.json();
  assert.ok(payload.data.some((row) => row.name === 'Phase 10 referral'));
  assert.equal(Object.hasOwn(payload.data[0] || {}, 'organizationId'), false);
  const denied = await fetch(`${baseUrl}/v1/contacts`, { headers: { Authorization: `Bearer ${rawKey}` } });
  assert.equal(denied.status, 403);
});

test('Phase 5 API migration preserves CRM data and supports secure deal workflows', async (t) => {
  await t.test('idempotent migration adds deal relationships and leaves existing records intact', async () => {
    const { connectDB } = require('../src/config/db');
    const connection = await connectDB();
    const [taskColumns, migrations] = await Promise.all([
      connection.query('PRAGMA table_info(tasks)'),
      connection.query('SELECT version, name FROM schema_migrations ORDER BY version'),
    ]);
    assert.ok(taskColumns.rows.some((column) => column.name === 'deal'));
    assert.deepEqual(migrations.rows.map((row) => row.version), [1, 2, 3, 4, 5, 7, 8]);
    const backupName = fs.readdirSync(tempRoot).find((name) => name.startsWith('legacy-crm.sqlite.pre-phase8-') && name.endsWith('.bak'));
    assert.ok(backupName, 'the pre-migration SQLite file is backed up before schema changes');
    const SQL = await initSqlJs();
    const preMigration = new SQL.Database(new Uint8Array(fs.readFileSync(path.join(tempRoot, backupName))));
    assert.equal(preMigration.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='organizations'").length, 0);
    preMigration.close();
    const [legacyLeadTenant, legacyContactTenant, membership] = await Promise.all([
      connection.query('SELECT organization_id FROM leads WHERE id=$1', [legacyLeadId]),
      connection.query('SELECT organization_id FROM contacts WHERE id=$1', [legacyContactId]),
      connection.query('SELECT role FROM organization_memberships WHERE organization_id=$1 AND user_id=$2', [LEGACY_ORGANIZATION_ID, managerId]),
    ]);
    assert.equal(legacyLeadTenant.rows[0].organization_id, LEGACY_ORGANIZATION_ID);
    assert.equal(legacyContactTenant.rows[0].organization_id, LEGACY_ORGANIZATION_ID);
    assert.equal(membership.rows[0].role, 'owner');
    const migratedOrganization = await connection.query('SELECT name,website,email,phone,address,default_currency,timezone FROM organizations WHERE id=$1', [LEGACY_ORGANIZATION_ID]);
    assert.deepEqual(migratedOrganization.rows[0], { name: 'Legacy CRM Workspace', website: 'https://legacy.example.test', email: 'support@legacy.example.test', phone: '+1 555 0100', address: 'Legacy office address', default_currency: 'INR', timezone: 'Asia/Kolkata' });
    const savedReports = await connection.query("SELECT name FROM sqlite_master WHERE type='table' AND name='saved_reports'");
    assert.equal(savedReports.rows.length, 1);
    await assert.rejects(connection.transaction(async () => {
      await connection.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [99, 'must_rollback']);
      throw new Error('rollback test');
    }));
    const rolledBack = await connection.query('SELECT version FROM schema_migrations WHERE version=99');
    assert.equal(rolledBack.rows.length, 0);
    const [contacts, leads, tasks] = await Promise.all([
      call('GET', '/contacts', managerToken), call('GET', '/leads', managerToken), call('GET', '/tasks', managerToken),
    ]);
    assert.equal(contacts.data.contacts.some((item) => item._id === legacyContactId), true);
    assert.equal(leads.data.leads.some((item) => item._id === legacyLeadId), true);
    assert.equal(tasks.data.tasks.some((item) => item._id === legacyTaskId), true);
  });

  await t.test('default pipeline, deal create/edit/list/detail and contact association are persistent', async () => {
    const pipelineResponse = await call('GET', '/pipelines', managerToken);
    expectStatus(pipelineResponse, 200);
    defaultPipeline = pipelineResponse.data.pipelines.find((pipeline) => pipeline.isDefault);
    assert.ok(defaultPipeline);
    defaultStages = defaultPipeline.stages;
    assert.deepEqual(defaultStages.map((stage) => stage.name), ['New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost']);

    const invalidContact = await call('POST', '/deals', managerToken, { title: 'Invalid contact', amount: 1, contactId: '55555555-5555-4555-8555-555555555555' });
    expectStatus(invalidContact, 400);
    const invalidCurrency = await call('POST', '/deals', managerToken, { title: 'Invalid currency', amount: 1, currency: 'US' });
    expectStatus(invalidCurrency, 400);
    expectStatus(await call('POST', '/deals', managerToken, { title: 'Invalid amount', amount: true }), 400);

    const created = await call('POST', '/deals', managerToken, {
      title: 'Legacy Co renewal', description: 'Initial opportunity', contactId: legacyContactId,
      pipelineId: defaultPipeline._id, stageId: defaultStages[0]._id, ownerId: agentId,
      amount: 2500, currency: 'USD', probability: 50, expectedCloseDate: new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10), priority: 'High', source: 'Referral',
    });
    expectStatus(created, 201);
    const dealId = created.data.deal._id;
    assert.equal(created.data.deal.contact._id, legacyContactId);
    assert.equal(created.data.deal.owner._id, agentId);
    assert.equal(created.data.deal.status, 'Open');

    const list = await call('GET', `/deals?q=${encodeURIComponent('Legacy Co renewal')}&status=Open&pipelineId=${defaultPipeline._id}`, managerToken);
    expectStatus(list, 200);
    assert.equal(list.data.total, 1);
    assert.equal(list.data.deals[0]._id, dealId);
    const detail = await call('GET', `/deals/${dealId}`, agentToken);
    expectStatus(detail, 200);
    assert.equal(detail.data.history.length, 1);
    assert.equal(detail.data.history[0].previousStage, null);

    const edited = await call('PATCH', `/deals/${dealId}`, agentToken, { title: 'Legacy Co renewal — revised', amount: 3000, description: 'Updated through the deal API' });
    expectStatus(edited, 200);
    assert.equal(edited.data.deal.title, 'Legacy Co renewal — revised');
    assert.equal(edited.data.deal.amount, 3000);
    assert.equal(edited.data.deal.contact._id, legacyContactId);
  });

  await t.test('stage transitions persist, write history, and enforce lost reasons', async () => {
    const detail = await call('GET', '/deals?q=Legacy%20Co%20renewal', managerToken);
    const deal = detail.data.deals[0];
    const moved = await call('PATCH', `/deals/${deal._id}/stage`, agentToken, { stageId: defaultStages[2]._id, expectedStageId: defaultStages[0]._id });
    expectStatus(moved, 200);
    assert.equal(moved.data.deal.stage._id, defaultStages[2]._id);
    assert.equal(moved.data.deal.probability, 40);
    const stale = await call('PATCH', `/deals/${deal._id}/stage`, agentToken, { stageId: defaultStages[1]._id, expectedStageId: defaultStages[0]._id });
    expectStatus(stale, 409);
    const noReason = await call('PATCH', `/deals/${deal._id}/stage`, agentToken, { stageId: defaultStages[6]._id, expectedStageId: defaultStages[2]._id });
    expectStatus(noReason, 400);
    const lost = await call('PATCH', `/deals/${deal._id}/stage`, agentToken, { stageId: defaultStages[6]._id, expectedStageId: defaultStages[2]._id, lostReason: 'Budget moved to a different project' });
    expectStatus(lost, 200);
    assert.equal(lost.data.deal.status, 'Lost');
    assert.equal(lost.data.deal.lostReason, 'Budget moved to a different project');
    const agentReopen = await call('PATCH', `/deals/${deal._id}/stage`, agentToken, { stageId: defaultStages[2]._id, expectedStageId: defaultStages[6]._id });
    expectStatus(agentReopen, 403);
    const history = await call('GET', `/deals/${deal._id}`, agentToken);
    assert.equal(history.data.history.length, 3);
    assert.equal(history.data.history.some((entry) => entry.newStage.name === 'Lost'), true);
    assert.equal(history.data.history.some((entry) => entry.previousStage?.name === 'New'), true);

    const board = await call('GET', `/deals/board?pipelineId=${defaultPipeline._id}`, agentToken);
    expectStatus(board, 200);
    assert.equal(board.data.deals.find((item) => item._id === deal._id).status, 'Lost');
  });

  await t.test('deal tasks, persisted board totals, and activity notes work with record access checks', async () => {
    const open = await call('POST', '/deals', managerToken, { title: 'Agent open opportunity', pipelineId: defaultPipeline._id, stageId: defaultStages[0]._id, ownerId: agentId, amount: 2000, currency: 'USD', probability: 25, expectedCloseDate: new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10) });
    expectStatus(open, 201);
    const task = await call('POST', '/tasks', agentToken, { title: 'Call about the renewal', dueDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10), type: 'Call', deal: open.data.deal._id });
    expectStatus(task, 201);
    assert.equal(task.data.task.deal._id, open.data.deal._id);
    const taskList = await call('GET', `/tasks?deal=${open.data.deal._id}`, agentToken);
    expectStatus(taskList, 200);
    assert.equal(taskList.data.total, 1);
    const board = await call('GET', `/deals/board?pipelineId=${defaultPipeline._id}`, agentToken);
    const boardDeal = board.data.deals.find((deal) => deal._id === open.data.deal._id);
    assert.equal(boardDeal.nextActivity.title, 'Call about the renewal');
    const newStageTotals = board.data.totals.find((item) => item.stageId === defaultStages[0]._id);
    assert.equal(newStageTotals.count, 1);
    assert.equal(newStageTotals.amounts.find((item) => item.currency === 'USD').amount, 2000);

    const note = await call('POST', `/deals/${open.data.deal._id}/activities`, agentToken, { type: 'note', notes: 'Customer requested pricing options.' });
    expectStatus(note, 201);
    const detail = await call('GET', `/deals/${open.data.deal._id}`, agentToken);
    assert.equal(detail.data.activities[0].notes, 'Customer requested pricing options.');
    assert.equal(detail.data.tasks.length, 1);
    const bothAssociations = await call('POST', '/tasks', managerToken, { title: 'Invalid combined task', dueDate: new Date().toISOString().slice(0, 10), lead: legacyLeadId, deal: open.data.deal._id });
    expectStatus(bothAssociations, 400);
    return open.data.deal._id;
  });

  await t.test('won workflows and manager forecasting keep currencies separate', async () => {
    const won = await call('POST', '/deals', managerToken, { title: 'EUR won opportunity', pipelineId: defaultPipeline._id, stageId: defaultStages[2]._id, ownerId: agentId, amount: 1000, currency: 'EUR', probability: 45, expectedCloseDate: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10) });
    expectStatus(won, 201);
    const converted = await call('PATCH', `/deals/${won.data.deal._id}/stage`, agentToken, { stageId: defaultStages[5]._id, expectedStageId: defaultStages[2]._id });
    expectStatus(converted, 200);
    assert.equal(converted.data.deal.status, 'Won');
    assert.ok(converted.data.deal.wonAt);

    const analytics = await call('GET', '/deals/analytics', managerToken);
    expectStatus(analytics, 200);
    const usd = analytics.data.currencies.find((row) => row.currency === 'USD');
    const eur = analytics.data.currencies.find((row) => row.currency === 'EUR');
    assert.equal(usd.openValue, 2000);
    assert.equal(usd.weightedOpenValue, 500);
    assert.equal(usd.lostValue, 3000);
    assert.equal(usd.totalValue, 5000);
    assert.equal(eur.wonValue, 1000);
    assert.equal(analytics.data.outcomes.averageDealSize.find((row) => row.currency === 'USD').amount, 2500);
    assert.equal(analytics.data.outcomes.wonCount, 1);
    assert.equal(analytics.data.expectedClosing.some((row) => row.currency === 'EUR'), false);
    assert.ok(analytics.data.outcomes.averageSalesCycleDays.some((row) => row.currency === 'EUR'));
    assert.equal(Array.isArray(analytics.data.closingSoon), true);
    const dateFrom = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const dateTo = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const ranged = await call('GET', `/deals/analytics?from=${dateFrom}&to=${dateTo}`, managerToken);
    expectStatus(ranged, 200);
    assert.equal(ranged.data.currencies.length, 1);
    assert.equal(ranged.data.currencies[0].currency, 'USD');
    assert.equal(ranged.data.currencies[0].openValue, 2000);
    const forbiddenAnalytics = await call('GET', '/deals/analytics', agentToken);
    expectStatus(forbiddenAnalytics, 403);
  });

  await t.test('pipeline creation, stage setup, ordering, and cross-pipeline validation', async () => {
    const created = await call('POST', '/pipelines', managerToken, { name: 'Renewal pipeline', description: 'For annual renewals' });
    expectStatus(created, 201);
    const pipelineId = created.data.pipeline._id;
    assert.equal(created.data.pipeline.stages.length, 7);
    const custom = await call('POST', `/pipelines/${pipelineId}/stages`, managerToken, { name: 'Security review', probability: 35, color: '#345678' });
    expectStatus(custom, 201);
    const configuredPipelines = await call('GET', '/pipelines', managerToken);
    const configuredStages = configuredPipelines.data.pipelines.find((pipeline) => pipeline._id === pipelineId).stages;
    assert.ok(configuredStages.find((stage) => stage._id === custom.data.stage._id).position < configuredStages.find((stage) => stage.outcome === 'won').position);
    const orderedIds = [custom.data.stage._id, ...created.data.pipeline.stages.map((stage) => stage._id)];
    const stageSettings = orderedIds.map((stageId) => {
      const stage = configuredStages.find((item) => item._id === stageId);
      return { stageId, name: stage.name, probability: stageId === custom.data.stage._id ? 30 : stage.probability, color: stageId === custom.data.stage._id ? '#abcdef' : stage.color };
    });
    const invalidOrder = [...orderedIds];
    [invalidOrder[0], invalidOrder[6]] = [invalidOrder[6], invalidOrder[0]];
    expectStatus(await call('PATCH', `/pipelines/${pipelineId}/stages/configuration`, managerToken, { stageIds: invalidOrder, stages: stageSettings }), 400);
    const reordered = await call('PATCH', `/pipelines/${pipelineId}/stages/configuration`, managerToken, { stageIds: orderedIds, stages: stageSettings });
    expectStatus(reordered, 200);
    assert.equal(reordered.data.stages[0]._id, custom.data.stage._id);
    assert.equal(reordered.data.stages[0].color, '#abcdef');
    const secondaryOrder = [...orderedIds];
    [secondaryOrder[0], secondaryOrder[1]] = [secondaryOrder[1], secondaryOrder[0]];
    expectStatus(await call('PATCH', `/pipelines/${pipelineId}/stages/order`, managerToken, { stageIds: secondaryOrder }), 200);
    const invalidStage = await call('POST', '/deals', managerToken, { title: 'Cross pipeline stage', pipelineId: defaultPipeline._id, stageId: custom.data.stage._id, amount: 1 });
    expectStatus(invalidStage, 400);
    const agentCreatePipeline = await call('POST', '/pipelines', agentToken, { name: 'Forbidden pipeline' });
    expectStatus(agentCreatePipeline, 403);
  });

  await t.test('ownership, contact permissions, unassigned manager deals, and delete authorization', async () => {
    const deniedContact = await call('POST', '/deals', agentToken, { title: 'Cannot use manager contact', contactId: legacyContactId, pipelineId: defaultPipeline._id, stageId: defaultStages[0]._id, amount: 20 });
    expectStatus(deniedContact, 403);
    const managerOwned = await call('POST', '/deals', managerToken, { title: 'Manager private opportunity', pipelineId: defaultPipeline._id, stageId: defaultStages[0]._id, amount: 500, currency: 'USD' });
    expectStatus(managerOwned, 201);
    expectStatus(await call('GET', `/deals/${managerOwned.data.deal._id}`, agentToken), 403);
    expectStatus(await call('DELETE', `/deals/${managerOwned.data.deal._id}`, agentToken), 403);
    const noAssignment = await call('POST', '/deals', managerToken, { title: 'Unassigned opportunity', pipelineId: defaultPipeline._id, stageId: defaultStages[0]._id, amount: 100, currency: 'USD', ownerId: '' });
    expectStatus(noAssignment, 201);
    assert.equal(noAssignment.data.deal.owner, null);
    const reassigned = await call('PATCH', `/deals/${noAssignment.data.deal._id}`, managerToken, { ownerId: agentId });
    expectStatus(reassigned, 200);
    assert.equal(reassigned.data.deal.owner._id, agentId);
    const task = await call('POST', '/tasks', agentToken, { title: 'Unlink when deleting deal', dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10), deal: noAssignment.data.deal._id });
    expectStatus(task, 201);
    const deleted = await call('DELETE', `/deals/${noAssignment.data.deal._id}`, managerToken);
    expectStatus(deleted, 200);
    const tasks = await call('GET', '/tasks', managerToken);
    const preservedTask = tasks.data.tasks.find((item) => item._id === task.data.task._id);
    assert.ok(preservedTask);
    assert.equal(preservedTask.deal, null);
  });
});

test('Phase 7 custom reports validate configurations, paginate data, and enforce private report access', async (t) => {
  await t.test('summary KPIs match persisted deal records and keep currencies separate', async () => {
    const [summary, deals] = await Promise.all([call('GET', '/reports/summary', managerToken), call('GET', '/deals?limit=100', managerToken)]);
    expectStatus(summary, 200);
    expectStatus(deals, 200);
    const expected = new Map();
    for (const deal of deals.data.deals.filter((item) => item.status === 'Open')) {
      const currency = deal.currency || 'USD';
      const entry = expected.get(currency) || { deals: 0, value: 0, weightedValue: 0 };
      entry.deals += 1;
      entry.value += Number(deal.amount || 0);
      entry.weightedValue += Number(deal.amount || 0) * Number(deal.probability || 0) / 100;
      expected.set(currency, entry);
    }
    const actual = new Map(summary.data.pipeline.open.map((item) => [item.currency, item]));
    assert.deepEqual([...actual.keys()].sort(), [...expected.keys()].sort());
    for (const [currency, values] of expected) {
      assert.equal(actual.get(currency).deals, values.deals);
      assert.ok(Math.abs(actual.get(currency).value - values.value) < 0.001);
      assert.ok(Math.abs(actual.get(currency).weightedValue - values.weightedValue) < 0.001);
    }
    expectStatus(await call('GET', '/reports/summary', agentToken), 403);
  });
  await t.test('team analytics expose the new deal and overdue task measures', async () => {
    const result = await call('GET', '/reports/team', managerToken);
    expectStatus(result, 200);
    const member = result.data.team.find((item) => item.userId === agentId);
    assert.ok(member);
    assert.ok(member.ownedDeals >= 1);
    assert.ok(Number.isInteger(member.wonDeals));
    assert.ok(Number.isInteger(member.lostDeals));
    assert.ok(Number.isInteger(member.overdueTasks));
    assert.ok(Array.isArray(member.dealValues));
  });
  await t.test('create, preview, edit, invalid config, and delete', async () => {
    const config = { entity: 'leads', columns: ['name', 'stage'], filters: [{ field: 'stage', operator: 'equals', value: 'Qualified' }], sort: { field: 'name', direction: 'asc' } };
    const created = await call('POST', '/reports/saved', managerToken, { name: 'Qualified leads', configuration: config });
    expectStatus(created, 201);
    const id = created.data.report._id;
    assert.equal(created.data.report.configuration.entity, 'leads');

    const preview = await call('POST', '/reports/preview', managerToken, { configuration: config, page: 1, limit: 1 });
    expectStatus(preview, 200);
    assert.ok(preview.data.total >= 1);
    assert.equal(preview.data.rows.length, 1);
    assert.deepEqual(Object.keys(preview.data.rows[0]), ['name', 'stage']);

    expectStatus(await call('POST', '/reports/saved', managerToken, { name: 'Unsafe', configuration: { ...config, columns: ['password'] } }), 400);
    const grouped = await call('POST', '/reports/preview', managerToken, { configuration: { entity: 'leads', columns: ['name'], filters: [], sort: {}, groupBy: 'stage', sumBy: 'dealValue' }, limit: 100 });
    expectStatus(grouped, 200);
    assert.equal(grouped.data.grouped, true);
    assert.ok(grouped.data.rows.every((row) => Number.isInteger(row.recordCount) && Number.isFinite(row.dealValue)));
    expectStatus(await call('GET', '/reports/saved', agentToken), 403);
    const updated = await call('PATCH', `/reports/saved/${id}`, managerToken, { name: 'Updated leads', configuration: { ...config, filters: [] } });
    expectStatus(updated, 200);
    assert.equal(updated.data.report.name, 'Updated leads');
    expectStatus(await call('DELETE', `/reports/saved/${id}`, agentToken), 403);
    expectStatus(await call('DELETE', `/reports/saved/${id}`, managerToken), 200);
  });
  await t.test('date filters reject reversed and malformed ranges', async () => {
    expectStatus(await call('GET', '/reports/overview?from=2026-12-01&to=2026-11-01', managerToken), 400);
    expectStatus(await call('GET', '/reports/overview?from=not-a-date', managerToken), 400);
    expectStatus(await call('GET', '/reports/summary?from=2026-11-01&timezone=Invalid%2FZone', managerToken), 400);
    const { dateAtTimezone } = require('../src/utils/helpers');
    assert.equal(dateAtTimezone('2026-01-01', false, 'Asia/Kolkata').toISOString(), '2025-12-31T18:30:00.000Z');
    assert.equal(dateAtTimezone('2026-01-01', true, 'Asia/Kolkata').toISOString(), '2026-01-01T18:29:59.999Z');
  });
});

test('Phase 8 cookie sessions enforce CSRF and revocation', async () => {
  const oldNodeEnv = process.env.NODE_ENV;
  const oldLegacyBearer = process.env.ALLOW_LEGACY_BEARER;
  process.env.NODE_ENV = 'production';
  process.env.ALLOW_LEGACY_BEARER = 'false';
  try {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'owner.phase5@gmail.com', password: 'Phase5-Password1' }),
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(Object.hasOwn(payload, 'token'), false, 'login must not return a bearer session token');
    const cookies = response.headers.get('set-cookie') || '';
    assert.match(cookies, /crm_session=[^;,]+/);
    assert.match(cookies, /crm_csrf=[^;,]+/);
    assert.match(cookies, /HttpOnly/);
    assert.match(cookies, /Secure/);
    assert.match(cookies, /SameSite=Lax/);
    const session = cookies.match(/crm_session=([^;,]+)/)?.[1];
    const csrfEncoded = cookies.match(/crm_csrf=([^;,]+)/)?.[1];
    assert.ok(session && csrfEncoded);
    const csrf = decodeURIComponent(csrfEncoded);
    const cookie = `crm_session=${session}; crm_csrf=${csrfEncoded}`;

    const me = await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: cookie } });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).activeOrganization._id, LEGACY_ORGANIZATION_ID);

    const noCsrf = await fetch(`${baseUrl}/auth/logout`, { method: 'POST', headers: { Cookie: `crm_session=${session}` } });
    assert.equal(noCsrf.status, 403);
    const Organization = require('../src/models/Organization');
    const OrganizationMembership = require('../src/models/OrganizationMembership');
    const { connectDB } = require('../src/config/db');
    const { ensureDefaultPipeline } = require('../src/utils/organizationSetup');
    const switchOrg = await Organization.create({ name: 'Switch destination', slug: 'switch-destination-test', status: 'active' });
    await OrganizationMembership.create({ organization: switchOrg._id, user: managerId, role: 'owner', status: 'active', invitedBy: managerId });
    await ensureDefaultPipeline(await connectDB(), switchOrg._id);
    const switched = await fetch(`${baseUrl}/organizations/switch`, { method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ organizationId: switchOrg._id }) });
    assert.equal(switched.status, 200);
    const switchedCookies = switched.headers.get('set-cookie') || '';
    const nextSession = switchedCookies.match(/crm_session=([^;,]+)/)?.[1];
    const nextCsrfEncoded = switchedCookies.match(/crm_csrf=([^;,]+)/)?.[1];
    assert.ok(nextSession && nextCsrfEncoded, 'workspace switching rotates the session and CSRF cookie');
    const nextCookie = `crm_session=${nextSession}; crm_csrf=${nextCsrfEncoded}`;
    assert.equal((await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: nextCookie } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: cookie } })).status, 401, 'the previous session is revoked after switching');
    const nextCsrf = decodeURIComponent(nextCsrfEncoded);
    const logoutAll = await fetch(`${baseUrl}/auth/logout-all`, { method: 'POST', headers: { Cookie: nextCookie, 'X-CSRF-Token': nextCsrf } });
    assert.equal(logoutAll.status, 200);
    const revoked = await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: nextCookie } });
    assert.equal(revoked.status, 401);

    const recoveryLogin = await fetch(`${baseUrl}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: 'owner.phase5@gmail.com', password: 'Phase5-Password1' }) });
    const recoveryCookies = recoveryLogin.headers.get('set-cookie') || '';
    const recoverySession = recoveryCookies.match(/crm_session=([^;,]+)/)?.[1];
    const recoveryCsrfEncoded = recoveryCookies.match(/crm_csrf=([^;,]+)/)?.[1];
    const recoveryCookie = `crm_session=${recoverySession}; crm_csrf=${recoveryCsrfEncoded}`;
    const recoveryCsrf = decodeURIComponent(recoveryCsrfEncoded);
    const suspended = await fetch(`${baseUrl}/organizations/current`, { method: 'PATCH', headers: { Cookie: recoveryCookie, 'X-CSRF-Token': recoveryCsrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'suspended' }) });
    assert.equal(suspended.status, 200);
    assert.equal((await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: recoveryCookie } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/leads`, { headers: { Cookie: recoveryCookie } })).status, 403);
    const reactivated = await fetch(`${baseUrl}/organizations/current`, { method: 'PATCH', headers: { Cookie: recoveryCookie, 'X-CSRF-Token': recoveryCsrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'active' }) });
    assert.equal(reactivated.status, 200);
    assert.equal((await fetch(`${baseUrl}/leads`, { headers: { Cookie: recoveryCookie } })).status, 200);

    const previousBootstrapSecret = process.env.BOOTSTRAP_SECRET;
    process.env.BOOTSTRAP_SECRET = 'phase8-test-bootstrap-secret-at-least-32';
    const bootstrap = await call('POST', '/auth/bootstrap', null, { bootstrapSecret: process.env.BOOTSTRAP_SECRET, name: 'Unauthorized second admin', email: 'second.admin@example.test', password: 'Long-Enough-Password-5', organizationName: 'Second admin workspace' });
    expectStatus(bootstrap, 409);
    if (previousBootstrapSecret === undefined) delete process.env.BOOTSTRAP_SECRET;
    else process.env.BOOTSTRAP_SECRET = previousBootstrapSecret;
  } finally {
    if (oldNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldNodeEnv;
    if (oldLegacyBearer === undefined) delete process.env.ALLOW_LEGACY_BEARER;
    else process.env.ALLOW_LEGACY_BEARER = oldLegacyBearer;
  }

  const signup = await call('POST', '/auth/signup', null, { name: 'Uninvited Person', email: 'nobody@example.test', password: 'Long-Enough-Password-1' });
  expectStatus(signup, 403);
});

test('Phase 8 invitation lifecycle hashes, rotates, consumes, and revokes tokens with organization RBAC', async () => {
  const { hash } = require('../src/utils/authSession');
  const { connectDB } = require('../src/config/db');
  const db = await connectDB();
  const created = await call('POST', '/organizations/invitations', managerToken, { email: 'invited.person@example.test', role: 'viewer' }, LEGACY_ORGANIZATION_ID);
  expectStatus(created, 201);
  assert.equal(created.data.message, 'Invitation email sent');
  const invitationId = created.data.invitation.id;
  assert.equal((await db.query('SELECT token_hash FROM organization_invitations WHERE id=$1', [invitationId])).rows[0].token_hash, hash(created.data.token));

  expectStatus(await call('POST', '/organizations/invitations', agentToken, { email: 'blocked@example.test', role: 'sales_rep' }, LEGACY_ORGANIZATION_ID), 403);
  const forbiddenRole = await call('POST', '/organizations/invitations', managerToken, { email: 'admin.invitee@example.test', role: 'admin' }, LEGACY_ORGANIZATION_ID);
  expectStatus(forbiddenRole, 201);
  const agentMembershipId = (await db.query('SELECT id FROM organization_memberships WHERE organization_id=$1 AND user_id=$2', [LEGACY_ORGANIZATION_ID, agentId])).rows[0].id;
  expectStatus(await call('PATCH', `/organizations/members/${agentMembershipId}/role`, agentToken, { role: 'owner' }, LEGACY_ORGANIZATION_ID), 403);

  const resent = await call('POST', `/organizations/invitations/${invitationId}/resend`, managerToken, undefined, LEGACY_ORGANIZATION_ID);
  expectStatus(resent, 200);
  assert.equal(resent.data.message, 'Invitation email sent again');
  assert.notEqual(resent.data.token, created.data.token);
  expectStatus(await call('POST', '/auth/signup', null, { name: 'Invited Person', email: 'invited.person@example.test', password: 'Long-Enough-Password-3', invitationToken: created.data.token }), 403);
  const accepted = await call('POST', '/auth/signup', null, { name: 'Invited Person', email: 'invited.person@example.test', password: 'Long-Enough-Password-3', invitationToken: resent.data.token });
  expectStatus(accepted, 201);
  assert.equal(accepted.data.user.organizationRole, 'viewer');
  assert.equal(Object.hasOwn(accepted.data, 'token'), false);
  const viewerToken = jwt.sign({ id: accepted.data.user._id, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
  expectStatus(await call('GET', '/leads', viewerToken, undefined, LEGACY_ORGANIZATION_ID), 200);
  expectStatus(await call('POST', '/leads', viewerToken, { name: 'Viewer cannot create', email: 'viewer@private.test' }, LEGACY_ORGANIZATION_ID), 403);
  expectStatus(await call('POST', '/organizations/invitations', viewerToken, { email: 'another@example.test', role: 'sales_rep' }, LEGACY_ORGANIZATION_ID), 403);

  const revoked = await call('POST', '/organizations/invitations', managerToken, { email: 'revoked.person@example.test', role: 'sales_rep' }, LEGACY_ORGANIZATION_ID);
  expectStatus(revoked, 201);
  expectStatus(await call('POST', `/organizations/invitations/${revoked.data.invitation.id}/revoke`, managerToken, undefined, LEGACY_ORGANIZATION_ID), 200);
  expectStatus(await call('POST', '/auth/signup', null, { name: 'Revoked Person', email: 'revoked.person@example.test', password: 'Long-Enough-Password-4', invitationToken: revoked.data.token }), 403);

  const ownerMembershipId = (await db.query('SELECT id FROM organization_memberships WHERE organization_id=$1 AND user_id=$2', [LEGACY_ORGANIZATION_ID, managerId])).rows[0].id;
  expectStatus(await call('DELETE', `/organizations/members/${ownerMembershipId}`, managerToken, undefined, LEGACY_ORGANIZATION_ID), 400);
});

test('invitation email includes the recipient and signup URL', async () => {
  const { sendInvitationEmail } = require('../src/services/email');
  const token = 'a'.repeat(43);
  const sent = await sendInvitationEmail({ email: 'member@gmail.com', organizationName: 'Northstar CRM', token });
  assert.deepEqual(sent.envelope.to, ['member@gmail.com']);
  const decodedMessage = sent.message.toString().replace(/=\r?\n/g, '').replace(/=3D/g, '=');
  assert.ok(decodedMessage.includes(`http://localhost:5173/login?invite=${token}`));
});

test('invitation provides a shareable link when SMTP is not configured', async () => {
  const environment = ['NODE_ENV', 'SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']
    .map((key) => [key, process.env[key]]);
  try {
    process.env.NODE_ENV = 'development';
    for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']) delete process.env[key];
    const result = await call('POST', '/organizations/invitations', managerToken, { email: 'mail-unavailable@example.test', role: 'sales_rep' }, LEGACY_ORGANIZATION_ID);
    expectStatus(result, 201);
    assert.equal(result.data.emailSent, false);
    assert.match(result.data.invitationUrl, /\/login\?invite=/);
    const { connectDB } = require('../src/config/db');
    const connection = await connectDB();
    const invitation = await connection.query('SELECT revoked_at FROM organization_invitations WHERE email=$1', ['mail-unavailable@example.test']);
    assert.equal(invitation.rows[0].revoked_at, null);
  } finally {
    for (const [key, value] of environment) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('Phase 8 organization creation and tenant boundaries isolate CRM, reports, and relationships', async () => {
  const { connectDB } = require('../src/config/db');
  const { runWithTenant } = require('../src/config/tenantContext');
  const { ensureDefaultPipeline } = require('../src/utils/organizationSetup');
  const Organization = require('../src/models/Organization');
  const OrganizationMembership = require('../src/models/OrganizationMembership');
  const User = require('../src/models/User');
  const Lead = require('../src/models/Lead');
  const Contact = require('../src/models/Contact');
  const Deal = require('../src/models/Deal');
  const Pipeline = require('../src/models/Pipeline');
  const PipelineStage = require('../src/models/PipelineStage');

  const createdWorkspace = await call('POST', '/organizations', managerToken, { name: 'Separate workspace' }, LEGACY_ORGANIZATION_ID);
  expectStatus(createdWorkspace, 201);
  assert.equal(createdWorkspace.data.organization.role, 'owner');
  const newOrgId = createdWorkspace.data.organization._id;
  const ownerMembership = await OrganizationMembership.findOne({ organization: newOrgId, user: managerId, role: 'owner' });
  assert.ok(ownerMembership);
  const originalOrgPipeline = await call('GET', '/pipelines', managerToken, undefined, LEGACY_ORGANIZATION_ID);
  const newOrgPipeline = await call('GET', '/pipelines', managerToken, undefined, newOrgId);
  expectStatus(originalOrgPipeline, 200);
  expectStatus(newOrgPipeline, 200);
  assert.ok(newOrgPipeline.data.pipelines.length);

  const organization = await Organization.create({ name: 'Private tenant', slug: 'private-tenant-test', status: 'active' });
  const otherUser = await User.create({ name: 'Private tenant user', email: 'private.tenant@example.test', password: 'Long-Enough-Password-2', role: 'agent' });
  await OrganizationMembership.create({ organization: organization._id, user: otherUser._id, role: 'owner', status: 'active', invitedBy: otherUser._id });
  const db = await connectDB();
  await ensureDefaultPipeline(db, organization._id);
  const privateData = await runWithTenant(organization._id, async () => {
    const lead = await Lead.create({ name: 'Private tenant confidential prospect', email: 'secret@private.test', organization: 'Private tenant', createdBy: otherUser._id, assignedTo: otherUser._id });
    const contact = await Contact.create({ name: 'Private tenant contact', email: 'contact@private.test', createdBy: otherUser._id, lead: lead._id });
    const pipeline = await Pipeline.findOne({ isDefault: 1 });
    const stage = await PipelineStage.findOne({ pipeline: pipeline._id, outcome: 'open' });
    const deal = await Deal.create({ title: 'Private tenant deal', createdBy: otherUser._id, owner: otherUser._id, pipeline: pipeline._id, stage: stage._id, contact: contact._id, amount: 987654 });
    return { lead, contact, deal };
  });
  const otherToken = jwt.sign({ id: otherUser._id, tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });

  assert.equal((await call('GET', `/leads/${privateData.lead._id}`, managerToken, undefined, LEGACY_ORGANIZATION_ID)).status, 404);
  assert.equal((await call('PATCH', `/leads/${privateData.lead._id}`, managerToken, { name: 'Attempted overwrite' }, LEGACY_ORGANIZATION_ID)).status, 404);
  assert.equal((await call('DELETE', `/leads/${privateData.lead._id}`, managerToken, undefined, LEGACY_ORGANIZATION_ID)).status, 404);
  const search = await call('GET', '/leads?q=confidential%20prospect', managerToken, undefined, LEGACY_ORGANIZATION_ID);
  expectStatus(search, 200);
  assert.equal(search.data.leads.length, 0);
  const exportPreview = await call('POST', '/reports/preview', managerToken, { configuration: { entity: 'leads', columns: ['name'], filters: [], sort: {} }, limit: 100 }, LEGACY_ORGANIZATION_ID);
  expectStatus(exportPreview, 200);
  assert.equal(exportPreview.data.rows.some((row) => row.name === privateData.lead.name), false);

  assert.equal((await call('GET', `/deals/${privateData.deal._id}`, managerToken, undefined, LEGACY_ORGANIZATION_ID)).status, 404);
  const crossOrgContact = await call('POST', '/deals', managerToken, { title: 'Cross tenant contact', pipelineId: defaultPipeline._id, stageId: defaultStages[0]._id, contactId: privateData.contact._id }, LEGACY_ORGANIZATION_ID);
  expectStatus(crossOrgContact, 400);
  const crossOrgAssignee = await call('POST', '/deals', managerToken, { title: 'Cross tenant owner', pipelineId: defaultPipeline._id, stageId: defaultStages[0]._id, ownerId: otherUser._id }, LEGACY_ORGANIZATION_ID);
  expectStatus(crossOrgAssignee, 400);
  assert.equal((await call('GET', '/leads', managerToken, undefined, organization._id)).status, 403);
  const otherTenantRead = await call('GET', `/leads/${privateData.lead._id}`, otherToken, undefined, organization._id);
  expectStatus(otherTenantRead, 200);

  await db.query('INSERT INTO saved_reports (id,organization_id,owner_id,name,configuration) VALUES ($1,$2,$3,$4,$5)', [require('crypto').randomUUID(), organization._id, otherUser._id, 'Private report', JSON.stringify({ entity: 'leads', columns: ['name'], filters: [], sort: {} })]);
  const reportRows = await db.query('SELECT id FROM saved_reports WHERE organization_id=$1 AND owner_id=$2', [organization._id, otherUser._id]);
  assert.equal((await call('PATCH', `/reports/saved/${reportRows.rows[0].id}`, managerToken, { name: 'Attempted report overwrite', configuration: { entity: 'leads', columns: ['name'], filters: [], sort: {} } }, LEGACY_ORGANIZATION_ID)).status, 404);

  const { getTenantId } = require('../src/config/tenantContext');
  assert.equal(getTenantId(), null);
  await assert.rejects(async () => Lead.find(), /Organization context required/);
  await assert.rejects(async () => runWithTenant(LEGACY_ORGANIZATION_ID, async () => await Lead.find({ organizationId: organization._id })), /Cross-organization query rejected/);
});

test('Phase 8 password changes revoke prior sessions and expired sessions are rejected', async () => {
  const loginCookie = async () => {
    const response = await fetch(`${baseUrl}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: 'agent.phase5@gmail.com', password: 'Phase5-Agent1' }) });
    assert.equal(response.status, 200);
    const cookies = response.headers.get('set-cookie') || '';
    const session = cookies.match(/crm_session=([^;,]+)/)?.[1];
    const csrf = cookies.match(/crm_csrf=([^;,]+)/)?.[1];
    assert.ok(session && csrf);
    return { cookie: `crm_session=${session}; crm_csrf=${csrf}`, csrf: decodeURIComponent(csrf) };
  };
  const first = await loginCookie();
  const second = await loginCookie();
  const changed = await fetch(`${baseUrl}/auth/change-password`, { method: 'POST', headers: { Cookie: first.cookie, 'X-CSRF-Token': first.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword: 'Phase5-Agent1', newPassword: 'Phase5-Agent-New1' }) });
  assert.equal(changed.status, 200);
  const rotated = changed.headers.get('set-cookie') || '';
  const newSession = rotated.match(/crm_session=([^;,]+)/)?.[1];
  const newCsrf = rotated.match(/crm_csrf=([^;,]+)/)?.[1];
  assert.ok(newSession && newCsrf);
  const newCookie = `crm_session=${newSession}; crm_csrf=${newCsrf}`;
  assert.equal((await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: newCookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: first.cookie } })).status, 401);
  assert.equal((await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: second.cookie } })).status, 401);

  const db = await require('../src/config/db').connectDB();
  await db.query("UPDATE auth_sessions SET expires_at='2000-01-01T00:00:00.000Z' WHERE token_hash=$1", [require('../src/utils/authSession').hash(newSession)]);
  assert.equal((await fetch(`${baseUrl}/auth/me`, { headers: { Cookie: newCookie } })).status, 401);
});
