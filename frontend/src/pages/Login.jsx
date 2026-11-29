import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, BriefcaseBusiness, Eye, EyeOff, LockKeyhole, ShieldCheck, Sparkles, UsersRound, UserRoundPlus } from 'lucide-react';
import { useAuth } from '../AuthContext.jsx';
import { errMsg } from '../api.js';
import { Alert } from '../components/ui.jsx';

export default function Login() {
  const { user, login, requestPasswordReset, resetPassword, signup, bootstrap } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('invite')) return 'signup';
    if (params.has('reset')) return 'reset';
    return 'login';
  });
  const [name, setName] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [invitationToken, setInvitationToken] = useState(() => new URLSearchParams(window.location.search).get('invite') || '');
  const [resetToken] = useState(() => new URLSearchParams(window.location.search).get('reset') || '');
  const isSignup = mode === 'signup';
  const isBootstrap = mode === 'bootstrap';
  const isForgot = mode === 'forgot';
  const isReset = mode === 'reset';
  const isLogin = mode === 'login';

  if (user) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      if (isSignup) await signup(name, identifier, password, invitationToken.trim());
      else if (isBootstrap) await bootstrap({ name, email: identifier, password, organizationName, bootstrapSecret });
      else if (isForgot) {
        const result = await requestPasswordReset(identifier);
        setSuccess(result.message);
      } else if (isReset) {
        if (password !== confirmPassword) {
          setError('Passwords do not match.');
          return;
        }
        const result = await resetPassword(resetToken, password);
        setMode('login');
        setPassword('');
        setConfirmPassword('');
        navigate('/login', { replace: true });
        setSuccess(result.message);
      } else {
        await login(identifier, password);
        navigate('/');
      }
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <aside className="login-showcase">
        <div className="login-brand">
          <span className="login-brand-mark"><BriefcaseBusiness size={20} strokeWidth={2.2} /></span>
          <span>Northstar <b>CRM</b></span>
        </div>

        <div className="showcase-content">
          <span className="showcase-eyebrow"><Sparkles size={14} /> YOUR BUSINESS, IN SYNC</span>
          <h1>Make every relationship <span>count.</span></h1>
          <p className="showcase-description">
            Bring your leads, customers, and team together in one clear view. Build stronger connections and keep every opportunity moving.
          </p>

          <div className="showcase-preview" aria-label="CRM workspace preview">
            <div className="preview-heading">
              <span className="preview-window-dots"><i /><i /><i /></span>
              <span>Opportunity overview</span>
              <span className="preview-live"><i /> Live</span>
            </div>
            <div className="preview-metrics">
              <div><span>Open opportunities</span><strong>24</strong><small>Across your pipeline</small></div>
              <div className="preview-chart" aria-hidden="true">
                <i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i />
              </div>
            </div>
            <div className="preview-progress">
              <span><i className="progress-dot indigo" /> New <b>08</b></span>
              <span><i className="progress-dot cyan" /> Qualified <b>10</b></span>
              <span><i className="progress-dot green" /> Won <b>06</b></span>
            </div>
          </div>
        </div>

        <div className="showcase-footer">
          <div className="team-avatars" aria-hidden="true"><span>AS</span><span>MK</span><span>JD</span><UsersRound size={15} /></div>
          <span>One team. Every opportunity.</span>
        </div>
      </aside>

      <main className="login-main">
        <div className="login-top-note"><ShieldCheck size={16} /> Secure team workspace</div>
        <section className="login-panel" aria-labelledby="login-title">
          <div className="login-mobile-brand">
            <span className="login-brand-mark"><BriefcaseBusiness size={19} strokeWidth={2.2} /></span>
            <span>Northstar <b>CRM</b></span>
          </div>
          <div className="login-heading">
            <span className="login-heading-icon">{isSignup || isBootstrap ? <UserRoundPlus size={19} /> : <LockKeyhole size={19} />}</span>
            <p className="login-kicker">{isSignup ? 'INVITED MEMBER' : isBootstrap ? 'FIRST WORKSPACE' : isForgot ? 'ACCOUNT RECOVERY' : isReset ? 'NEW PASSWORD' : 'WELCOME BACK'}</p>
            <h2 id="login-title">{isSignup ? 'Accept your invitation' : isBootstrap ? 'Set up your workspace' : isForgot ? 'Forgot your password?' : isReset ? 'Choose a new password' : 'Sign in to your account'}</h2>
            <p>{isSignup ? 'Create your individual account to join this workspace.' : isBootstrap ? 'Complete the one-time setup using the secret configured by your administrator.' : isForgot ? 'Enter your account email and we’ll send a reset link if it matches an active account.' : isReset ? 'Choose a strong password with at least 10 characters.' : 'Enter your details to access your workspace.'}</p>
          </div>

          <form className="login-form" onSubmit={submit}>
            <Alert>{error}</Alert>
            <Alert kind="ok">{success}</Alert>
            {(isSignup || isBootstrap) && <label className="login-field">
              <span>Full name</span>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Your name" maxLength={100} required />
            </label>}
            {isBootstrap && <label className="login-field"><span>Organization name</span><input value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} maxLength={120} required /></label>}
            {!isReset && <label className="login-field">
              <span>{isSignup || isBootstrap || isForgot ? 'Email address' : 'Username or email'}</span>
              <input
                type={isSignup || isBootstrap || isForgot ? 'email' : 'text'}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete={isSignup || isBootstrap || isForgot ? 'email' : 'username'}
                placeholder={isSignup || isBootstrap || isForgot ? 'you@example.com' : 'Enter your username or email'}
                required
              />
            </label>}
            {isSignup && <label className="login-field"><span>Invitation token</span><input value={invitationToken} onChange={(e) => setInvitationToken(e.target.value)} autoComplete="off" required /></label>}
            {isBootstrap && <label className="login-field"><span>One-time bootstrap secret</span><input type="password" value={bootstrapSecret} onChange={(e) => setBootstrapSecret(e.target.value)} autoComplete="off" minLength={32} required /></label>}
            {!isForgot && <label className="login-field">
              <span>{isReset ? 'New password' : 'Password'}</span>
              <div className="login-password-wrap">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={isSignup || isBootstrap || isReset ? 'new-password' : 'current-password'}
                  placeholder="Enter your password"
                  minLength={isSignup || isBootstrap || isReset ? 10 : undefined}
                  maxLength={72}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>
            }
            {isLogin && <small className="auth-field-hint">Passwords are case-sensitive. Check your password manager for the saved login.</small>}
            {isReset && <label className="login-field">
              <span>Confirm new password</span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Re-enter your new password"
                minLength={10}
                maxLength={72}
                required
              />
            </label>}

            <button className="login-submit" disabled={busy}>
              <span>{busy
                ? (isSignup ? 'Creating account...' : isBootstrap ? 'Setting up workspace...' : isForgot ? 'Sending reset link...' : isReset ? 'Updating password...' : 'Signing you in...')
                : (isSignup ? 'Accept invitation' : isBootstrap ? 'Create workspace' : isForgot ? 'Send reset link' : isReset ? 'Reset password' : 'Sign in')}</span>
              {!busy && <ArrowRight size={17} />}
            </button>
          </form>

          {isSignup ? <p className="auth-switch">Already have an account? <button type="button" onClick={() => { setMode('login'); setError(''); }}>Sign in to accept the invitation</button></p>
            : isBootstrap ? <p className="auth-switch"><button type="button" onClick={() => { setMode('login'); setError(''); }}>Back to sign in</button></p>
              : isForgot || isReset
                ? <p className="auth-switch"><button type="button" onClick={() => { setMode('login'); setError(''); setSuccess(''); navigate('/login', { replace: true }); }}>Back to sign in</button></p>
                : <><p className="auth-switch">Have an invitation? <button type="button" onClick={() => { setMode('signup'); setError(''); setSuccess(''); }}>Create an account</button></p><p className="auth-switch"><button type="button" onClick={() => { setMode('bootstrap'); setError(''); setSuccess(''); }}>Set up the first workspace</button></p></>}

          {isLogin && <p className="auth-switch"><button type="button" onClick={() => { setMode('forgot'); setError(''); setSuccess(''); }}>Forgot password?</button></p>}

          <p className="login-security-note"><ShieldCheck size={14} /> Your account is protected with secure sign-in.</p>
        </section>
        <footer className="login-footer">Â© 2026 Northstar CRM <span>Â·</span> Built for better relationships</footer>
      </main>
    </div>
  );
}
