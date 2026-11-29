const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const initSqlJs = require('sql.js');

let databasePromise;
let database;
let databasePath;
const transactionContext = new AsyncLocalStorage();
let transactionLock = Promise.resolve();

const schema = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, username TEXT UNIQUE, password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'agent', department TEXT NOT NULL DEFAULT 'Sales', job_title TEXT NOT NULL DEFAULT 'Sales representative', monthly_sales_target REAL NOT NULL DEFAULT 0, token_version INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS organizations (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, logo TEXT, email TEXT, phone TEXT, website TEXT, address TEXT, industry TEXT, country TEXT, timezone TEXT NOT NULL DEFAULT 'UTC', default_currency TEXT NOT NULL DEFAULT 'USD', status TEXT NOT NULL DEFAULT 'active', created_by TEXT REFERENCES users(id) ON DELETE SET NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS organization_memberships (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), invited_by TEXT REFERENCES users(id) ON DELETE SET NULL, UNIQUE(organization_id, user_id));
CREATE TABLE IF NOT EXISTS organization_invitations (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, email TEXT NOT NULL, role TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, accepted_at TEXT, revoked_at TEXT, invited_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS auth_sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE, csrf_hash TEXT NOT NULL, active_organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL, token_version INTEGER NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS audit_events (id TEXT PRIMARY KEY, organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL, actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL, action TEXT NOT NULL, target_type TEXT, target_id TEXT, request_id TEXT, metadata TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS bootstrap_state (key TEXT PRIMARY KEY, used_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), user_id TEXT REFERENCES users(id) ON DELETE SET NULL);
CREATE TABLE IF NOT EXISTS leads (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, phone TEXT, organization TEXT, source TEXT NOT NULL DEFAULT 'Other', stage TEXT NOT NULL DEFAULT 'New', deal_value REAL NOT NULL DEFAULT 0, probability REAL NOT NULL DEFAULT 20, expected_close_date TEXT, priority TEXT NOT NULL DEFAULT 'Medium', converted_at TEXT, assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL, created_by TEXT NOT NULL REFERENCES users(id), notes TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS contacts (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, phone TEXT, organization TEXT, category TEXT NOT NULL DEFAULT 'Customer', status TEXT NOT NULL DEFAULT 'Active', industry TEXT, lifetime_value REAL NOT NULL DEFAULT 0, monthly_recurring_revenue REAL NOT NULL DEFAULT 0, tags TEXT NOT NULL DEFAULT '[]', notes TEXT, assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL, lead TEXT REFERENCES leads(id) ON DELETE SET NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, type TEXT NOT NULL DEFAULT 'Follow-up', due_date TEXT NOT NULL, assigned_to TEXT NOT NULL REFERENCES users(id), lead TEXT REFERENCES leads(id) ON DELETE SET NULL, priority TEXT NOT NULL DEFAULT 'Medium', status TEXT NOT NULL DEFAULT 'Pending', created_by TEXT NOT NULL REFERENCES users(id), completed_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), start_date TEXT, category TEXT, tags TEXT NOT NULL DEFAULT '[]', estimated_duration INTEGER, actual_duration INTEGER);
CREATE TABLE IF NOT EXISTS activities (id TEXT PRIMARY KEY, lead TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE, user TEXT NOT NULL REFERENCES users(id), type TEXT NOT NULL, notes TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS contact_activities (id TEXT PRIMARY KEY, contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, user TEXT NOT NULL REFERENCES users(id), type TEXT NOT NULL, notes TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS purchases (id TEXT PRIMARY KEY, contact TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, description TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'Paid', purchased_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS workspace_settings (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE DEFAULT 'workspace', company_name TEXT NOT NULL DEFAULT 'Northstar CRM', website TEXT NOT NULL DEFAULT '', support_email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'USD', timezone TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS saved_reports (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, configuration TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS pipelines (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, is_default INTEGER NOT NULL DEFAULT 0, created_by TEXT REFERENCES users(id) ON DELETE SET NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS pipeline_stages (id TEXT PRIMARY KEY, pipeline_id TEXT NOT NULL REFERENCES pipelines(id) ON DELETE CASCADE, name TEXT NOT NULL, position INTEGER NOT NULL, probability REAL NOT NULL DEFAULT 0, color TEXT NOT NULL DEFAULT '#7b6ce0', outcome TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(pipeline_id, name), UNIQUE(pipeline_id, position));
CREATE TABLE IF NOT EXISTS deals (id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL, owner_id TEXT REFERENCES users(id) ON DELETE SET NULL, pipeline_id TEXT NOT NULL REFERENCES pipelines(id) ON DELETE RESTRICT, stage_id TEXT NOT NULL REFERENCES pipeline_stages(id) ON DELETE RESTRICT, amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'USD', probability REAL NOT NULL DEFAULT 20, expected_close_date TEXT, status TEXT NOT NULL DEFAULT 'Open', source TEXT, priority TEXT NOT NULL DEFAULT 'Medium', created_by TEXT NOT NULL REFERENCES users(id), won_at TEXT, lost_at TEXT, lost_reason TEXT, version INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS deal_stage_history (id TEXT PRIMARY KEY, deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE, previous_stage_id TEXT REFERENCES pipeline_stages(id) ON DELETE SET NULL, new_stage_id TEXT NOT NULL REFERENCES pipeline_stages(id) ON DELETE RESTRICT, changed_by TEXT REFERENCES users(id) ON DELETE SET NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE TABLE IF NOT EXISTS deal_activities (id TEXT PRIMARY KEY, deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE, user_id TEXT REFERENCES users(id) ON DELETE SET NULL, type TEXT NOT NULL, notes TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
CREATE INDEX IF NOT EXISTS leads_assigned_idx ON leads(assigned_to); CREATE INDEX IF NOT EXISTS leads_stage_idx ON leads(stage); CREATE INDEX IF NOT EXISTS contacts_assigned_idx ON contacts(assigned_to); CREATE INDEX IF NOT EXISTS tasks_assigned_idx ON tasks(assigned_to); CREATE INDEX IF NOT EXISTS tasks_lead_idx ON tasks(lead); CREATE INDEX IF NOT EXISTS activities_lead_idx ON activities(lead); CREATE INDEX IF NOT EXISTS contact_activities_contact_idx ON contact_activities(contact); CREATE INDEX IF NOT EXISTS purchases_contact_idx ON purchases(contact);
CREATE INDEX IF NOT EXISTS deals_owner_idx ON deals(owner_id); CREATE INDEX IF NOT EXISTS deals_pipeline_stage_idx ON deals(pipeline_id, stage_id); CREATE INDEX IF NOT EXISTS deals_contact_idx ON deals(contact_id); CREATE INDEX IF NOT EXISTS deal_history_deal_idx ON deal_stage_history(deal_id, created_at); CREATE INDEX IF NOT EXISTS deal_activities_deal_idx ON deal_activities(deal_id, created_at);
`;

const DEFAULT_PIPELINE_ID = '10000000-0000-4000-8000-000000000001';
const LEGACY_ORGANIZATION_ID = '80000000-0000-4000-8000-000000000001';
const DEFAULT_STAGES = [
  ['10000000-0000-4000-8000-000000000011', 'New', 0, 10, '#738198', 'open'],
  ['10000000-0000-4000-8000-000000000012', 'Contacted', 1, 20, '#4e8de6', 'open'],
  ['10000000-0000-4000-8000-000000000013', 'Qualified', 2, 40, '#765be8', 'open'],
  ['10000000-0000-4000-8000-000000000014', 'Proposal', 3, 60, '#9b64d8', 'open'],
  ['10000000-0000-4000-8000-000000000015', 'Negotiation', 4, 80, '#d59038', 'open'],
  ['10000000-0000-4000-8000-000000000016', 'Won', 5, 100, '#16845e', 'won'],
  ['10000000-0000-4000-8000-000000000017', 'Lost', 6, 0, '#c24659', 'lost'],
];

function encodeValue(value) {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

function persist() {
  const bytes = database.export();
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  fs.writeFileSync(databasePath, Buffer.from(bytes));
}

function normalizeQuery(text, params) {
  const values = params;
  let sql = text.replace(/\bNOW\(\)/gi, "strftime('%Y-%m-%dT%H:%M:%fZ','now')");
  sql = sql.replace(/\s+ILIKE\s+(\$\d+)/gi, ' LIKE $1 COLLATE NOCASE');
  sql = sql.replace(/::int\b/gi, '');
  const arrayParameters = new Map();
  sql = sql.replace(/("?[a-z_]+"?)\s*=\s*ANY\(\$(\d+)\)/gi, (_match, column, indexText) => {
    const list = Array.isArray(values[Number(indexText) - 1]) ? values[Number(indexText) - 1] : [];
    const marker = `__any_${arrayParameters.size}__`;
    arrayParameters.set(marker, list);
    return list.length ? `${column} IN (${marker})` : '0 = 1';
  });
  const bindings = [];
  sql = sql.replace(/__any_\d+__|\$(\d+)/g, (match, indexText) => {
    if (match.startsWith('__any_')) {
      const list = arrayParameters.get(match) || [];
      bindings.push(...list.map(encodeValue));
      return list.map(() => '?').join(', ');
    }
    bindings.push(encodeValue(values[Number(indexText) - 1]));
    return '?';
  });
  return { sql, bindings };
}

function createStore() {
  return {
    async query(text, params = []) {
      if (!transactionContext.getStore()) await transactionLock;
      const { sql, bindings } = normalizeQuery(text, params);
      const isRead = /^\s*(SELECT|PRAGMA)\b/i.test(sql);
      try {
        if (isRead) {
          const statement = database.prepare(sql);
          statement.bind(bindings);
          const rows = [];
          while (statement.step()) rows.push(statement.getAsObject());
          statement.free();
          return { rows, rowCount: rows.length };
        }
        const statement = database.prepare(sql);
        statement.bind(bindings);
        const rows = [];
        while (statement.step()) rows.push(statement.getAsObject());
        statement.free();
        const rowCount = database.getRowsModified();
        if (!transactionContext.getStore()) persist();
        return { rows, rowCount };
      } catch (error) {
        if (error.message && /UNIQUE constraint failed|PRIMARY KEY constraint failed/i.test(error.message)) error.code = '23505';
        if (error.message && /FOREIGN KEY constraint failed/i.test(error.message)) error.code = '23503';
        throw error;
      }
    },
    exec(text) { database.exec(text); persist(); },
    async transaction(work) {
      if (transactionContext.getStore()) return work();
      const previous = transactionLock;
      let release;
      transactionLock = new Promise((resolve) => { release = resolve; });
      await previous;
      database.exec('BEGIN IMMEDIATE');
      try {
        const result = await transactionContext.run(true, work);
        database.exec('COMMIT');
        persist();
        return result;
      } catch (error) {
        try { database.exec('ROLLBACK'); } finally { persist(); }
        throw error;
      } finally { release(); }
    },
  };
}

async function connectDB() {
  if (!databasePromise) {
    databasePromise = (async () => {
      const SQL = await initSqlJs();
      databasePath = process.env.SQLITE_DB_PATH
        ? path.resolve(process.env.SQLITE_DB_PATH)
        : path.join(__dirname, '../../data/crm.sqlite');
      fs.mkdirSync(path.dirname(databasePath), { recursive: true });
      const existingDatabaseFile = fs.existsSync(databasePath);
      database = existingDatabaseFile
        ? new SQL.Database(new Uint8Array(fs.readFileSync(databasePath)))
        : new SQL.Database();
      if (existingDatabaseFile) {
        const migrationTable = database.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'");
        const migrationFour = migrationTable[0]?.values.length ? database.exec('SELECT version FROM schema_migrations WHERE version=4') : [];
        if (!migrationFour[0]?.values.length) {
          const stamp = new Date().toISOString().replace(/[:.]/g, '-');
          const suffix = require('crypto').randomBytes(4).toString('hex');
          const backupPath = `${databasePath}.pre-phase8-${stamp}-${suffix}.bak`;
          fs.copyFileSync(databasePath, backupPath, fs.constants.COPYFILE_EXCL);
        }
      }
      const store = createStore();
      store.exec(schema);
      await applyMigrations(store);
      return store;
    })().catch((error) => { databasePromise = undefined; throw error; });
  }
  return databasePromise;
}

async function applyMigrations(store) {
  await store.query("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))) ");
  const migration4 = await store.query('SELECT version FROM schema_migrations WHERE version=4');
  const shouldCopyLegacySettings = migration4.rows.length === 0;
  const taskColumns = await store.query('PRAGMA table_info(tasks)');
  for (const [name, definition] of [['start_date', 'TEXT'], ['category', 'TEXT'], ['tags', "TEXT NOT NULL DEFAULT '[]'"], ['estimated_duration', 'INTEGER'], ['actual_duration', 'INTEGER']]) {
    if (!taskColumns.rows.some((column) => column.name === name)) await store.query(`ALTER TABLE tasks ADD COLUMN ${name} ${definition}`);
  }
  if (!taskColumns.rows.some((column) => column.name === 'deal')) {
    await store.query('ALTER TABLE tasks ADD COLUMN deal TEXT REFERENCES deals(id) ON DELETE SET NULL');
  }
  const dealColumns = await store.query('PRAGMA table_info(deals)');
  if (!dealColumns.rows.some((column) => column.name === 'version')) await store.query('ALTER TABLE deals ADD COLUMN version INTEGER NOT NULL DEFAULT 0');
  await store.query('CREATE INDEX IF NOT EXISTS tasks_deal_idx ON tasks(deal)');
  await store.query('INSERT OR IGNORE INTO pipelines (id, name, description, is_default) VALUES ($1, $2, $3, 1)', [DEFAULT_PIPELINE_ID, 'Sales pipeline', 'Default deal pipeline']);
  for (const [id, name, position, probability, color, outcome] of DEFAULT_STAGES) {
    await store.query('INSERT OR IGNORE INTO pipeline_stages (id, pipeline_id, name, position, probability, color, outcome) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, DEFAULT_PIPELINE_ID, name, position, probability, color, outcome]);
  }
  await store.query('INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (1, $1)', ['deals_and_pipelines']);
  await store.query('INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (2, $1)', ['deal_optimistic_version']);
  await store.query('CREATE INDEX IF NOT EXISTS saved_reports_owner_idx ON saved_reports(owner_id, updated_at)');
  await store.query('INSERT OR IGNORE INTO schema_migrations (version, name) VALUES (3, $1)', ['saved_reports']);
  await store.transaction(async () => {
    const orgColumns = await store.query('PRAGMA table_info(organizations)');
    if (!orgColumns.rows.some((column) => column.name === 'address')) await store.query('ALTER TABLE organizations ADD COLUMN address TEXT');
    for (const [name, definition] of [['email_verified', 'INTEGER NOT NULL DEFAULT 0'], ['profile_picture', 'TEXT'], ['last_login', 'TEXT']]) {
      const columns = await store.query('PRAGMA table_info(users)');
      if (!columns.rows.some((column) => column.name === name)) await store.query(`ALTER TABLE users ADD COLUMN ${name} ${definition}`);
    }
    const users = await store.query('SELECT id, role FROM users ORDER BY created_at, id');
    const organizations = await store.query('SELECT COUNT(*) AS count FROM organizations');
    if (Number(organizations.rows[0].count) === 0 && users.rows.length) {
      await store.query('INSERT INTO organizations (id,name,slug,timezone,default_currency,status,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [LEGACY_ORGANIZATION_ID, 'Northstar CRM', 'northstar', 'UTC', 'USD', 'active', users.rows.find((user) => user.role === 'superadmin')?.id || users.rows[0].id]);
      for (const user of users.rows) {
        const role = user.role === 'superadmin' ? 'owner' : user.role === 'manager' ? 'admin' : 'sales_rep';
        await store.query('INSERT OR IGNORE INTO organization_memberships (id,organization_id,user_id,role,status) VALUES ($1,$2,$3,$4,$5)', [require('crypto').randomUUID(), LEGACY_ORGANIZATION_ID, user.id, role, 'active']);
      }
    }
    const org = await store.query('SELECT id FROM organizations ORDER BY created_at, id LIMIT 1');
    const fallbackOrganizationId = org.rows[0]?.id;
    if (shouldCopyLegacySettings && fallbackOrganizationId) {
      const legacySettings = await store.query("SELECT company_name,website,support_email,phone,address,currency,timezone FROM workspace_settings WHERE key='workspace' LIMIT 1");
      if (legacySettings.rows[0]) {
        const settings = legacySettings.rows[0];
        await store.query('UPDATE organizations SET name=$1,website=$2,email=$3,phone=$4,address=$5,default_currency=$6,timezone=$7,updated_at=NOW() WHERE id=$8', [settings.company_name || 'Northstar CRM', settings.website || '', settings.support_email || '', settings.phone || '', settings.address || '', settings.currency || 'USD', settings.timezone || 'UTC', fallbackOrganizationId]);
      }
    }
    const tenantTables = ['leads','contacts','tasks','activities','contact_activities','purchases','pipelines','pipeline_stages','deals','deal_stage_history','deal_activities','saved_reports','workspace_settings'];
    for (const table of tenantTables) {
      const columns = await store.query(`PRAGMA table_info(${table})`);
      if (!columns.rows.some((column) => column.name === 'organization_id')) await store.query(`ALTER TABLE ${table} ADD COLUMN organization_id TEXT REFERENCES organizations(id) ON DELETE CASCADE`);
      if (fallbackOrganizationId) await store.query(`UPDATE ${table} SET organization_id=$1 WHERE organization_id IS NULL`, [fallbackOrganizationId]);
      await store.query(`CREATE INDEX IF NOT EXISTS ${table}_organization_idx ON ${table}(organization_id)`);
    }
    await store.query('CREATE INDEX IF NOT EXISTS memberships_user_idx ON organization_memberships(user_id,status)');
    await store.query('CREATE INDEX IF NOT EXISTS memberships_org_role_idx ON organization_memberships(organization_id,role,status)');
    await store.query('CREATE INDEX IF NOT EXISTS invitations_org_email_idx ON organization_invitations(organization_id,email,expires_at)');
    await store.query('CREATE INDEX IF NOT EXISTS sessions_user_expiry_idx ON auth_sessions(user_id,expires_at)');
    await store.query('CREATE INDEX IF NOT EXISTS audit_org_created_idx ON audit_events(organization_id,created_at)');
    await store.query('CREATE INDEX IF NOT EXISTS leads_org_assigned_idx ON leads(organization_id,assigned_to,created_at)');
    await store.query('CREATE INDEX IF NOT EXISTS contacts_org_assigned_idx ON contacts(organization_id,assigned_to,created_at)');
    await store.query('CREATE INDEX IF NOT EXISTS tasks_org_assigned_due_idx ON tasks(organization_id,assigned_to,due_date)');
    await store.query('CREATE INDEX IF NOT EXISTS deals_org_pipeline_stage_idx ON deals(organization_id,pipeline_id,stage_id)');
    await store.query('CREATE INDEX IF NOT EXISTS pipeline_stages_org_pipeline_position_idx ON pipeline_stages(organization_id,pipeline_id,position)');
    await store.query('CREATE INDEX IF NOT EXISTS saved_reports_org_owner_idx ON saved_reports(organization_id,owner_id,updated_at)');
    await store.query('INSERT OR IGNORE INTO schema_migrations (version,name) VALUES (4,$1)', ['multi_tenant_identity_and_sessions']);
    await store.query(`CREATE TABLE IF NOT EXISTS integration_connections (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, provider TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'not_connected', config TEXT NOT NULL DEFAULT '{}', last_error TEXT, last_synced_at TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), UNIQUE(organization_id,provider))`);
    await store.query(`CREATE TABLE IF NOT EXISTS workflows (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, name TEXT NOT NULL, definition TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 0, created_by TEXT REFERENCES users(id), updated_by TEXT REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
    await store.query(`CREATE TABLE IF NOT EXISTS workflow_executions (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, workflow_version INTEGER NOT NULL, event_id TEXT NOT NULL, event_type TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, result TEXT NOT NULL DEFAULT '{}', error TEXT, started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), finished_at TEXT, UNIQUE(organization_id,workflow_id,event_id))`);
    await store.query(`CREATE TABLE IF NOT EXISTS webhook_endpoints (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, name TEXT NOT NULL, url TEXT NOT NULL, secret_hash TEXT NOT NULL, secret_ciphertext TEXT NOT NULL, events TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_by TEXT REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
    await store.query(`CREATE TABLE IF NOT EXISTS webhook_deliveries (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, endpoint_id TEXT NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE, event_id TEXT NOT NULL, event_type TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, response_code INTEGER, error TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), completed_at TEXT, UNIQUE(endpoint_id,event_id))`);
    await store.query(`CREATE TABLE IF NOT EXISTS developer_api_keys (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL, revoked_at TEXT, last_used_at TEXT, created_by TEXT REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
    await store.query(`CREATE TABLE IF NOT EXISTS api_usage (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE, api_key_id TEXT REFERENCES developer_api_keys(id) ON DELETE SET NULL, method TEXT NOT NULL, path TEXT NOT NULL, status INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
    for (const [table, index, fields] of [['workflows','workflows_org_active_idx','organization_id,active,updated_at'],['workflow_executions','workflow_exec_org_time_idx','organization_id,started_at'],['webhook_endpoints','webhook_org_enabled_idx','organization_id,enabled'],['webhook_deliveries','webhook_delivery_org_time_idx','organization_id,created_at'],['developer_api_keys','api_keys_org_created_idx','organization_id,created_at'],['api_usage','api_usage_org_time_idx','organization_id,created_at']]) await store.query(`CREATE INDEX IF NOT EXISTS ${index} ON ${table}(${fields})`);
    await store.query('INSERT OR IGNORE INTO schema_migrations (version,name) VALUES (5,$1)', ['phase10_integration_automation']);
    await store.query('DROP TABLE IF EXISTS ai_messages');
    await store.query('DROP TABLE IF EXISTS ai_usage');
    await store.query('DROP TABLE IF EXISTS ai_insights');
    await store.query('DROP TABLE IF EXISTS ai_conversations');
    await store.query('DROP TABLE IF EXISTS ai_organization_settings');
    await store.query('DELETE FROM schema_migrations WHERE version=6');
    const adminEmailMigration = await store.query('SELECT version FROM schema_migrations WHERE version=7');
    if (!adminEmailMigration.rows.length) {
      const defaultAdmin = await store.query('SELECT id FROM users WHERE email=$1 AND username=$2 AND role=$3 LIMIT 1', ['admin@crm.test', 'admin', 'superadmin']);
      if (defaultAdmin.rows[0]) {
        const emailOwner = await store.query('SELECT id FROM users WHERE email=$1 LIMIT 1', ['admin@gmail.com']);
        if (!emailOwner.rows.length) {
          await store.query('UPDATE users SET email=$1 WHERE id=$2', ['admin@gmail.com', defaultAdmin.rows[0].id]);
        } else {
          console.warn('Skipped default admin email update because admin@gmail.com is already assigned to another account.');
        }
      }
      await store.query('INSERT OR IGNORE INTO schema_migrations (version,name) VALUES (7,$1)', ['default_admin_gmail_address']);
    }
      await store.query(`CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      )`);
      await store.query('CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx ON password_reset_tokens(user_id,used_at,expires_at)');
      await store.query('INSERT OR IGNORE INTO schema_migrations (version,name) VALUES (8,$1)', ['password_reset_tokens']);
  });
}

module.exports = { connectDB };
