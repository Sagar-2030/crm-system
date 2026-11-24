const defineModel = require('./sqlModel');
module.exports = defineModel('Organization', 'organizations', {
  name: 'name', slug: 'slug', logo: 'logo', email: 'email', phone: 'phone', website: 'website', address: 'address',
  industry: 'industry', country: 'country', timezone: 'timezone', defaultCurrency: 'default_currency',
  status: 'status', createdBy: 'created_by',
}, { timezone: 'UTC', defaultCurrency: 'USD', status: 'active' });
