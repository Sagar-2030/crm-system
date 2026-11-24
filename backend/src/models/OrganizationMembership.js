const defineModel = require('./sqlModel');
module.exports = defineModel('OrganizationMembership', 'organization_memberships', {
  organization: 'organization_id', user: 'user_id', role: 'role', status: 'status', joinedAt: 'joined_at', invitedBy: 'invited_by',
}, { role: 'sales_rep', status: 'active' }, { organization: { model: 'Organization' }, user: { model: 'User' }, invitedBy: { model: 'User' } });
