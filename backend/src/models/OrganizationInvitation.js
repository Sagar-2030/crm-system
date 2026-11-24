const defineModel = require('./sqlModel');
module.exports = defineModel('OrganizationInvitation', 'organization_invitations', {
  organization: 'organization_id', email: 'email', role: 'role', tokenHash: 'token_hash', expiresAt: 'expires_at', acceptedAt: 'accepted_at', revokedAt: 'revoked_at', invitedBy: 'invited_by',
}, {}, { organization: { model: 'Organization' }, invitedBy: { model: 'User' } });
