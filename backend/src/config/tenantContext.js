const { AsyncLocalStorage } = require('async_hooks');

const context = new AsyncLocalStorage();

function runWithTenant(organizationId, callback) {
  if (!organizationId) throw new Error('Organization context is required for tenant data access');
  return context.run({ organizationId: String(organizationId) }, callback);
}

function getTenantId() {
  return context.getStore()?.organizationId || null;
}

module.exports = { runWithTenant, getTenantId };
