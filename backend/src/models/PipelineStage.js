const defineModel = require('./sqlModel');
module.exports = defineModel('PipelineStage', 'pipeline_stages', { pipeline: 'pipeline_id', name: 'name', position: 'position', probability: 'probability', color: 'color', outcome: 'outcome' }, { probability: 0, color: '#7b6ce0', outcome: 'open' }, { pipeline: { model: 'Pipeline' } });
