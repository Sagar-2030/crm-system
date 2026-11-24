const { randomUUID } = require('crypto');

const defaultStages = [
  ['New', 0, 10, '#738198', 'open'],
  ['Contacted', 1, 20, '#4e8de6', 'open'],
  ['Qualified', 2, 40, '#765be8', 'open'],
  ['Proposal', 3, 60, '#9b64d8', 'open'],
  ['Negotiation', 4, 80, '#d59038', 'open'],
  ['Won', 5, 100, '#16845e', 'won'],
  ['Lost', 6, 0, '#c24659', 'lost'],
];

async function ensureDefaultPipeline(db, organizationId) {
  const existing = await db.query('SELECT id FROM pipelines WHERE organization_id=$1 LIMIT 1', [organizationId]);
  if (existing.rows.length) return existing.rows[0].id;
  const unassigned = await db.query('SELECT id FROM pipelines WHERE organization_id IS NULL ORDER BY is_default DESC, created_at, id LIMIT 1');
  if (unassigned.rows[0]) {
    const pipelineId = unassigned.rows[0].id;
    await db.query('UPDATE pipelines SET organization_id=$1 WHERE id=$2 AND organization_id IS NULL', [organizationId, pipelineId]);
    await db.query('UPDATE pipeline_stages SET organization_id=$1 WHERE pipeline_id=$2 AND organization_id IS NULL', [organizationId, pipelineId]);
    return pipelineId;
  }
  const pipelineId = randomUUID();
  await db.query('INSERT INTO pipelines (id,organization_id,name,description,is_default) VALUES ($1,$2,$3,$4,1)', [pipelineId, organizationId, 'Sales pipeline', 'Default deal pipeline']);
  for (const [name, position, probability, color, outcome] of defaultStages) {
    await db.query('INSERT INTO pipeline_stages (id,organization_id,pipeline_id,name,position,probability,color,outcome) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [randomUUID(), organizationId, pipelineId, name, position, probability, color, outcome]);
  }
  return pipelineId;
}

module.exports = { ensureDefaultPipeline };
