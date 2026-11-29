import { useCallback, useEffect, useState } from 'react';
import { Copy, MailPlus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import api, { errMsg, ROLE_LABELS } from '../api.js';
import { useAuth } from '../AuthContext.jsx';
import { buildShareableInvitationUrl } from '../invitationLink.js';
import { Alert, Field } from '../components/ui.jsx';

const INVITABLE_ROLES = ['sales_manager', 'sales_rep', 'viewer'];

export default function Users() {
  const { user, organizationRole, canManageWorkspace, activeOrganization } = useAuth();
  const [members, setMembers] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('sales_rep');
  const [inviteResult, setInviteResult] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [memberResult, inviteResultResponse] = await Promise.all([
        api.get('/organizations/members'),
        canManageWorkspace ? api.get('/organizations/invitations') : Promise.resolve({ data: { invitations: [] } }),
      ]);
      setMembers(memberResult.data.members || []);
      setInvitations(inviteResultResponse.data.invitations || []);
      setError('');
    } catch (e) { setError(errMsg(e)); }
  }, [canManageWorkspace]);

  useEffect(() => { load(); }, [load]);

  const invite = async (event) => {
    event.preventDefault();
    setError(''); setMessage(''); setInviteResult(null); setBusy(true);
    try {
      const { data } = await api.post('/organizations/invitations', { email, role });
      setInviteResult({ ...data, invitationUrl: buildShareableInvitationUrl(data.token, window.location.origin) });
      setMessage(data.emailSent ? `Invitation email sent to ${email}.` : `Email isn't configured. Copy the invitation link and send it to ${email}.`);
      setEmail('');
      await load();
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(false); }
  };

  const changeRole = async (membership, nextRole) => {
    setError(''); setMessage('');
    try {
      await api.patch(`/organizations/members/${membership.id}/role`, { role: nextRole });
      setMessage('Member role updated. Their existing sessions were signed out.');
      await load();
    } catch (e) { setError(errMsg(e)); await load(); }
  };

  const remove = async (membership) => {
    if (!window.confirm(`Remove ${membership.user?.name || 'this member'} from ${activeOrganization?.name || 'this workspace'}?`)) return;
    setError(''); setMessage('');
    try {
      await api.delete(`/organizations/members/${membership.id}`);
      setMessage('Member removed from this workspace.');
      await load();
    } catch (e) { setError(errMsg(e)); }
  };

  const invitationAction = async (invitation, action) => {
    setError(''); setMessage(''); setInviteResult(null);
    try {
      const { data } = action === 'resend'
        ? await api.post(`/organizations/invitations/${invitation.id}/resend`)
        : await api.post(`/organizations/invitations/${invitation.id}/revoke`);
      if (action === 'resend') {
        setInviteResult({ ...data, invitationUrl: buildShareableInvitationUrl(data.token, window.location.origin) });
        setMessage(data.emailSent ? `Invitation email sent again to ${invitation.email}.` : `Email isn't configured. Copy the new invitation link and send it to ${invitation.email}.`);
      }
      else setMessage('Invitation revoked.');
      await load();
    } catch (e) { setError(errMsg(e)); }
  };

  const copyInvitation = async () => {
    if (!inviteResult?.invitationUrl) return;
    try {
      await navigator.clipboard.writeText(inviteResult.invitationUrl);
      setMessage('Invitation link copied. Send it to the member.');
    } catch {
      setError('Could not copy automatically. Select the invitation link and copy it manually.');
    }
  };

  const roleOptions = organizationRole === 'owner' ? ['owner', 'admin', ...INVITABLE_ROLES] : INVITABLE_ROLES;

  return <div>
    <div className="page-head"><div><h2>Organization members</h2><p className="muted small">Manage access to {activeOrganization?.name || 'this workspace'}.</p></div></div>
    <Alert>{error}</Alert><Alert kind="ok">{message}</Alert>

    {canManageWorkspace && <section className="card settings-workspace">
      <h3><MailPlus size={18} /> Invite a member</h3>
      <p className="muted small">Invitations are emailed when email is configured. Otherwise, copy the link and send it yourself. Copied links use this browser&apos;s address; for another device, open the CRM using a network-accessible address first. Invitations expire in seven days.</p>
      <form onSubmit={invite} className="form-grid member-invite-form">
        <Field label="Email address"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></Field>
        <Field label="Organization role"><select value={role} onChange={(event) => setRole(event.target.value)}><option value="sales_rep">{ROLE_LABELS.sales_rep}</option><option value="sales_manager">{ROLE_LABELS.sales_manager}</option><option value="viewer">{ROLE_LABELS.viewer}</option>{organizationRole === 'owner' && <option value="admin">{ROLE_LABELS.admin}</option>}</select></Field>
        <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Create invitation'}</button>
      </form>
      {inviteResult && !inviteResult.emailSent && <div className="form-grid">
        <Field label="Invitation link"><input readOnly value={inviteResult.invitationUrl} onFocus={(event) => event.currentTarget.select()} /></Field>
        <button className="btn" type="button" onClick={copyInvitation}><Copy size={15} /> Copy link</button>
      </div>}
    </section>}

    <section className="card table-wrap">
      <div className="page-head"><h3>Members</h3><span className="muted small">{members.length} total</span></div>
      <table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Account</th><th>Last sign in</th><th /></tr></thead>
        <tbody>{members.map((member) => <tr key={member.id}>
          <td><strong>{member.user?.name || 'Unknown user'}</strong></td><td>{member.user?.email || '—'}</td>
          <td>{canManageWorkspace && member.user?._id !== user?._id && (organizationRole === 'owner' || !['owner', 'admin'].includes(member.role))
            ? <select aria-label={`Role for ${member.user.name}`} value={member.role} onChange={(event) => changeRole(member, event.target.value)}>{roleOptions.map((item) => <option key={item} value={item}>{ROLE_LABELS[item]}</option>)}</select>
            : <span><ShieldCheck size={14} /> {ROLE_LABELS[member.role] || member.role}</span>}</td>
          <td>{member.user?.isActive ? 'Active' : 'Disabled'}</td><td>{member.user?.lastLogin ? new Date(member.user.lastLogin).toLocaleDateString() : '—'}</td>
          <td>{canManageWorkspace && member.user?._id !== user?._id && <button className="btn" type="button" onClick={() => remove(member)} aria-label={`Remove ${member.user?.name}`}><Trash2 size={15} /> Remove</button>}</td>
        </tr>)}</tbody>
      </table>
    </section>

    {canManageWorkspace && <section className="card table-wrap">
      <div className="page-head"><h3>Pending invitations</h3><span className="muted small">{invitations.length} pending</span></div>
      <table><thead><tr><th>Email</th><th>Role</th><th>Expires</th><th>Actions</th></tr></thead>
        <tbody>{invitations.map((invitation) => <tr key={invitation.id}><td>{invitation.email}</td><td>{ROLE_LABELS[invitation.role] || invitation.role}</td><td>{new Date(invitation.expiresAt).toLocaleDateString()}</td><td className="table-actions"><button className="btn" type="button" onClick={() => invitationAction(invitation, 'resend')}><RefreshCw size={14} /> Resend</button><button className="btn" type="button" onClick={() => invitationAction(invitation, 'revoke')}><Trash2 size={14} /> Revoke</button></td></tr>)}</tbody>
      </table>
    </section>}
  </div>;
}
