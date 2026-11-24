const { randomUUID } = require('crypto');
const { connectDB } = require('../config/db');

async function recordAudit(req, action, targetType, targetId, metadata = {}) {
  const safeMetadata = {};
  for (const [key, value] of Object.entries(metadata || {})) {
    if (/password|token|secret|cookie|authorization|credential/i.test(key)) continue;
    if (['string', 'number', 'boolean'].includes(typeof value) || value == null) safeMetadata[key] = value;
  }
  await (await connectDB()).query('INSERT INTO audit_events (id,organization_id,actor_user_id,action,target_type,target_id,request_id,metadata) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [randomUUID(), req.organization?._id || null, req.user?._id || null, action, targetType || null, targetId || null, req.requestId || null, JSON.stringify(safeMetadata)]);
}

module.exports = { recordAudit };
