const defineModel = require('./sqlModel');
module.exports = defineModel('ContactActivity', 'contact_activities', { contact: 'contact', user: 'user', type: 'type', notes: 'notes' }, {}, { user: { model: 'User' }, contact: { model: 'Contact' } });
