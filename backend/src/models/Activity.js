const defineModel = require('./sqlModel');
module.exports = defineModel('Activity', 'activities', { lead: 'lead', user: 'user', type: 'type', notes: 'notes' }, {}, { user: { model: 'User' }, lead: { model: 'Lead' } });
