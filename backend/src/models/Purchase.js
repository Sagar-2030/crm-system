const defineModel = require('./sqlModel');
module.exports = defineModel('Purchase', 'purchases', { contact: 'contact', description: 'description', amount: 'amount', status: 'status', purchasedAt: 'purchased_at', createdBy: 'created_by' }, { amount: 0, status: 'Paid' }, { contact: { model: 'Contact' } });
