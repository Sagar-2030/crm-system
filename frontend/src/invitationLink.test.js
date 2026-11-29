import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildShareableInvitationUrl } from './invitationLink.js';

test('builds the signup link on the current client origin and preserves its token', () => {
  const token = 'token+/with=special?chars';
  const link = new URL(buildShareableInvitationUrl(token, 'https://crm.example.test'));

  assert.equal(link.origin, 'https://crm.example.test');
  assert.equal(link.pathname, '/login');
  assert.equal(link.searchParams.get('invite'), token);
});

test('rejects a missing invitation token', () => {
  assert.throws(() => buildShareableInvitationUrl('', 'http://localhost:5173'), {
    name: 'TypeError',
  });
});
