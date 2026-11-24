const defineModel = require('./sqlModel');
module.exports = defineModel('Pipeline', 'pipelines', { name: 'name', description: 'description', isDefault: 'is_default', createdBy: 'created_by' }, { description: '', isDefault: false }, { createdBy: { model: 'User' } });
