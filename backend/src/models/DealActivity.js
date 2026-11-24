const defineModel = require('./sqlModel');
module.exports = defineModel('DealActivity', 'deal_activities', { deal: 'deal_id', user: 'user_id', type: 'type', notes: 'notes' }, {}, { deal: { model: 'Deal' }, user: { model: 'User' } });
