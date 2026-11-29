import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../AuthContext.jsx';
import api, { errMsg } from '../api.js';
import { Alert, Field } from '../components/ui.jsx';

const emptyWorkspace = { companyName: '', website: '', supportEmail: '', phone: '', address: '', currency: 'USD', timezone: 'UTC', industry: '', country: '', logo: '' };

function PasswordField({ id, label, value, onChange, visible, onToggle, autoComplete, minLength, describedBy, invalid = false, required = true }) {
  return (
    <div className="field settings-password-field">
      <span id={`${id}-label`}>{label}</span>
      <div className="login-password-wrap settings-password-wrap">
        <input
          id={id}
          aria-labelledby={`${id}-label`}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          minLength={minLength}
          required={required}
        />
        <button
          type="button"
          className="password-toggle"
          onClick={onToggle}
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </div>
  );
}

function passwordStrength(value) {
  if (!value) return { score: 0, label: 'Not entered' };
  let score = 1;
  if (value.length >= 12) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value) && /[^a-zA-Z0-9]/.test(value)) score += 1;
  return { score, label: ['Not entered', 'Weak', 'Fair', 'Good', 'Strong'][score] };
}

export default function Settings() {
  const { user, updateUser, canManageWorkspace, organizationRole, logout } = useAuth();
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profileEmail, setProfileEmail] = useState(user?.email || '');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [password, setPassword] = useState({ currentPassword: '', newPassword: '' });
  const [confirmPassword, setConfirmPassword] = useState('');
  const [visiblePasswords, setVisiblePasswords] = useState({ current: false, next: false, confirm: false });
  const [workspace, setWorkspace] = useState(emptyWorkspace);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get('/settings').then(({ data }) => { setWorkspace({ ...emptyWorkspace, ...data.settings }); localStorage.setItem('crm_currency', data.settings.currency || 'USD'); localStorage.setItem('crm_timezone', data.settings.timezone || ''); }).catch((e) => setError(errMsg(e)));
  }, []);

  const saveProfile = async (event) => {
    event.preventDefault(); setError(''); setMessage(''); setSaving(true);
    const emailChanged = profileEmail.trim().toLowerCase() !== (user?.email || '').trim().toLowerCase();
    const profile = { name: profileName };
    if (emailChanged) {
      profile.email = profileEmail;
      profile.currentPassword = emailCurrentPassword;
    }
    try {
      const { data } = await api.patch('/auth/profile', profile);
      updateUser(data.user);
      setProfileName(data.user.name);
      setProfileEmail(data.user.email);
      setEmailCurrentPassword('');
      setMessage(emailChanged ? 'Email updated. Use the new address to sign in.' : 'Profile saved.');
    }
    catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  };

  const changePassword = async (event) => {
    event.preventDefault(); setError(''); setMessage('');
    if (password.newPassword !== confirmPassword) { setError('The new passwords do not match.'); return; }
    if (password.currentPassword === password.newPassword) { setError('Choose a new password that is different from your current password.'); return; }
    setSaving(true);
    try {
      const { data } = await api.post('/auth/change-password', password);
      setPassword({ currentPassword: '', newPassword: '' });
      setConfirmPassword('');
      setVisiblePasswords({ current: false, next: false, confirm: false });
      setMessage(data.message || 'Password updated. Other sessions have been signed out.');
    }
    catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  };

  const updatePassword = (key, value) => {
    setPassword((current) => ({ ...current, [key]: value }));
    setError('');
    setMessage('');
  };

  const saveWorkspace = async (event) => {
    event.preventDefault(); setError(''); setMessage(''); setSaving(true);
    try { const { data } = await api.patch('/settings', workspace); setWorkspace(data.settings); localStorage.setItem('crm_currency', data.settings.currency); localStorage.setItem('crm_timezone', data.settings.timezone || ''); window.dispatchEvent(new Event('crm-settings-updated')); setMessage('Company settings saved.'); }
    catch (e) { setError(errMsg(e)); } finally { setSaving(false); }
  };

  const suspendWorkspace = async () => {
    if (!window.confirm('Suspend this workspace? CRM access will pause until an owner reactivates it.')) return;
    setSaving(true); setError('');
    try { await api.patch('/organizations/current', { status: 'suspended' }); window.location.assign('/'); }
    catch (e) { setError(errMsg(e)); setSaving(false); }
  };

  const deactivateAccount = async () => {
    const currentPassword = window.prompt('Enter your current password to deactivate your account.');
    if (currentPassword === null) return;
    setSaving(true); setError('');
    try { await api.post('/auth/deactivate', { password: currentPassword }); logout(); window.location.assign('/login'); }
    catch (e) { setError(errMsg(e)); setSaving(false); }
  };

  return <div className="settings-page"><div className="page-head"><div><h2>Settings</h2><p className="muted small">Manage your profile, workspace, and secure access.</p></div></div><Alert>{error}</Alert><Alert kind="ok">{message}</Alert>
    <div className="grid-2 settings-grid">
      <section className="card"><h3>Your profile</h3><p className="muted small">Your name appears in activity and assignment lists.</p><form onSubmit={saveProfile} className="form-grid"><Field label="Display name"><input value={profileName} onChange={(e) => setProfileName(e.target.value)} required maxLength={100} /></Field><Field label="Email"><input type="email" value={profileEmail} onChange={(e) => setProfileEmail(e.target.value)} autoComplete="email" maxLength={254} required /></Field>{profileEmail.trim().toLowerCase() !== (user?.email || '').trim().toLowerCase() && <Field label="Current password to confirm email change"><input type="password" value={emailCurrentPassword} onChange={(e) => setEmailCurrentPassword(e.target.value)} autoComplete="current-password" maxLength={72} required /></Field>}<button className="btn primary" disabled={saving}>Save profile</button></form></section>
      <section className="card"><h3>Password & security</h3><p className="muted small">Use at least 10 characters, up to 72 bytes. A longer password with a mix of character types is harder to guess.</p><form onSubmit={changePassword} className="form-grid password-change-form">
        <PasswordField id="current-password" label="Current password" value={password.currentPassword} onChange={(e) => updatePassword('currentPassword', e.target.value)} visible={visiblePasswords.current} onToggle={() => setVisiblePasswords((state) => ({ ...state, current: !state.current }))} autoComplete="current-password" />
        <PasswordField id="new-password" label="New password" value={password.newPassword} onChange={(e) => updatePassword('newPassword', e.target.value)} visible={visiblePasswords.next} onToggle={() => setVisiblePasswords((state) => ({ ...state, next: !state.next }))} autoComplete="new-password" minLength={10} describedBy="new-password-guidance" />
        <div id="new-password-guidance" className="password-guidance" aria-live="polite">
          <span>At least 10 characters</span>
          <span className={`password-strength strength-${passwordStrength(password.newPassword).score}`}><span className="strength-track" aria-hidden="true">{[1, 2, 3, 4].map((part) => <i key={part} className={part <= passwordStrength(password.newPassword).score ? 'filled' : ''} />)}</span>{password.newPassword ? `Strength: ${passwordStrength(password.newPassword).label}` : 'Longer is stronger'}</span>
        </div>
        <PasswordField id="confirm-password" label="Confirm new password" value={confirmPassword} onChange={(e) => { setConfirmPassword(e.target.value); setError(''); setMessage(''); }} visible={visiblePasswords.confirm} onToggle={() => setVisiblePasswords((state) => ({ ...state, confirm: !state.confirm }))} autoComplete="new-password" describedBy={confirmPassword ? 'password-match-feedback' : undefined} invalid={Boolean(confirmPassword && confirmPassword !== password.newPassword)} />
        {confirmPassword && <p id="password-match-feedback" className={`password-match ${confirmPassword === password.newPassword ? 'matches' : 'does-not-match'}`} aria-live="polite">{confirmPassword === password.newPassword ? 'Passwords match.' : 'Passwords do not match yet.'}</p>}
        <button className="btn primary" disabled={saving}>{saving ? 'Updating…' : 'Update password'}</button>
      </form></section>
      <section className="card"><h3>Account status</h3><p className="muted small">Deactivating your account revokes all active sessions and prevents future sign-ins. Contact an organization owner if you need access restored.</p><button type="button" className="btn" disabled={saving} onClick={deactivateAccount}>Deactivate my account</button></section>
      {canManageWorkspace && <section className="card settings-workspace"><h3>Organization profile</h3><p className="muted small">Workspace identity and reporting preferences. Currency selection changes labels and formatting; it does not convert previously entered amounts.</p><form onSubmit={saveWorkspace} className="form-grid"><Field label="Organization name"><input value={workspace.companyName} onChange={(e) => setWorkspace({ ...workspace, companyName: e.target.value })} required maxLength={120} /></Field><Field label="Logo URL"><input type="url" value={workspace.logo} onChange={(e) => setWorkspace({ ...workspace, logo: e.target.value })} placeholder="https://example.com/logo.png" /></Field><Field label="Website"><input type="url" value={workspace.website} onChange={(e) => setWorkspace({ ...workspace, website: e.target.value })} placeholder="https://example.com" /></Field><Field label="Organization email"><input type="email" value={workspace.supportEmail} onChange={(e) => setWorkspace({ ...workspace, supportEmail: e.target.value })} /></Field><Field label="Phone"><input value={workspace.phone} onChange={(e) => setWorkspace({ ...workspace, phone: e.target.value })} /></Field><Field label="Address"><textarea rows="2" value={workspace.address} onChange={(e) => setWorkspace({ ...workspace, address: e.target.value })} /></Field><Field label="Industry"><input value={workspace.industry} onChange={(e) => setWorkspace({ ...workspace, industry: e.target.value })} maxLength={100} /></Field><Field label="Country"><input value={workspace.country} onChange={(e) => setWorkspace({ ...workspace, country: e.target.value })} maxLength={100} /></Field><Field label="Reporting currency"><select value={workspace.currency} onChange={(e) => setWorkspace({ ...workspace, currency: e.target.value })}><option value="USD">US Dollar (USD)</option><option value="INR">Indian Rupee (INR)</option><option value="EUR">Euro (EUR)</option><option value="GBP">British Pound (GBP)</option></select></Field><Field label="Workspace timezone"><input value={workspace.timezone} onChange={(e) => setWorkspace({ ...workspace, timezone: e.target.value })} placeholder="Asia/Kolkata" /></Field><button className="btn primary" disabled={saving}>Save organization profile</button></form></section>}
      {canManageWorkspace && organizationRole === 'owner' && <section className="card"><h3>Workspace status</h3><p className="muted small">Suspending pauses access to this workspace's CRM records. You can reactivate it later from the workspace banner.</p><button type="button" className="btn" disabled={saving} onClick={suspendWorkspace}>Suspend workspace</button></section>}
      <section className="card"><h3>Appearance</h3><p className="muted small">Choose a theme that works for your workspace.</p><p>Use the theme control at the bottom of the sidebar to switch between light and dark mode. Your preference is saved on this device.</p></section>
    </div>
  </div>;
}
