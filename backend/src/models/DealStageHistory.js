const defineModel = require('./sqlModel');
module.exports = defineModel('DealStageHistory', 'deal_stage_history', { deal: 'deal_id', previousStage: 'previous_stage_id', newStage: 'new_stage_id', changedBy: 'changed_by' }, {}, { deal: { model: 'Deal' }, previousStage: { model: 'PipelineStage' }, newStage: { model: 'PipelineStage' }, changedBy: { model: 'User' } });
