import {StrictMode, Suspense, lazy, useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Brand} from './Brand';
import {client, type ReportingClient} from './neon';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './style.css';

const Dashboard = lazy(() => import('./Dashboard').then(module => ({default: module.Dashboard})));
const url = new URL(location.href);
const resetToken = url.searchParams.get('token');
const invalidLink = url.searchParams.has('error');
if (resetToken || invalidLink) history.replaceState(history.state, '', url.pathname);

function App({client}: {client: ReportingClient}) {
  const {data: session, isPending, error: sessionError, refetch} = client.auth.useSession();
  const [reset, setReset] = useState(resetToken);
  const [role, setRole] = useState<{userId: string; value: string}>();
  const [message, setMessage] = useState(invalidLink ? 'This link is invalid or has expired. Request a new password reset link.' : '');
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [signup, setSignup] = useState(false);
  const [roleAttempt, setRoleAttempt] = useState(0);
  // One self-registration attempt per signed-in user, per page load, so a
  // failed insert cannot loop. A fresh sign-in tries again.
  const registerAttempted = useRef(false);
  const registerUserId = useRef<string | undefined>(undefined);
  const userId = session?.user.id;

  useEffect(() => {
    if (!userId) return;
    if (registerUserId.current !== userId) {registerUserId.current = userId; registerAttempted.current = false;}
    let current = true;
    const email = session?.user.email;
    client.from('user_profiles').select('role').eq('user_id', userId).maybeSingle().then(async ({data, error}) => {
      if (!current) return;
      // No profile row yet: register as pending so an admin can see and
      // approve this account in Settings. This also covers accounts created
      // before the Settings section existed.
      if (!error && !data && email && !registerAttempted.current) {
        registerAttempted.current = true;
        await client.from('user_profiles')
          .insert({user_id: userId, email, name: session?.user.name ?? null, role: 'pending'});
        // Re-read the row: the insert may have raced with another
        // registration of the same account, in which case it now exists.
        if (current) {setRoleAttempt(n => n + 1); return;}
      }
      if (current) setRole({userId, value: error ? 'error' : data?.role ?? 'unapproved'});
    }, () => {if (current) setRole({userId, value: 'error'});});
    return () => {current = false;};
  }, [client, userId, roleAttempt, session?.user.email, session?.user.name]);

  const currentRole = role?.userId === userId ? role?.value : undefined;
  async function authenticate(form: HTMLFormElement) {
    const fields = new FormData(form);
    const email = String(fields.get('email') ?? '').trim();
    const password = String(fields.get('password') ?? '');
    setBusy(true);
    setMessage('');
    try {
      if (reset) {
        const {error} = await client.auth.resetPassword({token: reset, newPassword: password});
        if (error) throw error;
        setReset(null);
        setRecovery(false);
        setMessage('Password updated. Sign in with your new password.');
      } else if (recovery) {
        const {error} = await client.auth.requestPasswordReset({email, redirectTo: location.origin + '/'});
        if (error) throw error;
        setMessage('If this address has an account, check your inbox for a password reset link.');
      } else if (signup) {
        const name = String(fields.get('name') ?? '').trim();
        const {data, error} = await client.auth.signUp.email({email, password, name});
        if (error) throw error;
        setSignup(false);
        // A fresh session means the sign-in already happened: the role check
        // registers this account as pending. Without one, the address needs
        // verifying first; signing in afterwards registers it.
        setMessage(data && 'session' in data
          ? 'Your account is waiting for an administrator to activate it.'
          : 'Account created. Check your inbox for a verification link, then sign in — your account waits for an administrator to activate it.');
      } else {
        const {error} = await client.auth.signIn.email({email, password, rememberMe: false});
        if (error) throw error;
      }
    } catch (error) {
      const detail = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
      const code = error && typeof error === 'object' && 'code' in error ? error.code : '';
      setMessage(code === 'INVALID_ORIGIN' || /^invalid origin\.?$/i.test(detail)
        ? `Neon Auth rejected ${location.origin}. Ask your ESGHub administrator to allow this address in Neon Auth settings.`
        : detail || 'Authentication could not be completed.');
    } finally {setBusy(false);}
  }

  async function signOut() {
    setBusy(true);
    try {
      const {error} = await client.auth.signOut();
      if (error) throw error;
      setRole(undefined);
      setMessage('');
    } catch {
      setMessage('Sign-out failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (session && !reset && (currentRole === 'admin' || currentRole === 'editor' || currentRole === 'viewer')) {
    return <Suspense fallback={<div className="auth-shell"><p role="status">Opening ESGHub…</p></div>}>
      {message && <p className="notice" role="alert">{message}</p>}
      <Dashboard key={session.user.id} client={client} isAdmin={currentRole === 'admin'} canEdit={currentRole === 'editor' || currentRole === 'admin'} notify={setMessage} signOut={signOut}/>
    </Suspense>;
  }
  return <div className="auth-shell">
    <div className="auth-card">
      <Brand/>
      {isPending && !reset ? <p role="status">Checking your session…</p> :
        sessionError && !reset ? <><h1>HQ access</h1><p role="alert">Could not check your sign-in.</p><button onClick={() => {void refetch();}}>Try again</button></> :
        session && !reset ? <>
          <h1>HQ access</h1>
          <p role="status">{currentRole === 'error' ? 'Access could not be checked.' :
            currentRole === 'pending' ? 'Your account is waiting for activation. Ask your ESGHub administrator to approve it.' :
            currentRole === 'unapproved' ? 'Ask your ESGHub administrator to activate your account.' : 'Checking reporting permissions…'}</p>
          {currentRole === 'error' && <button onClick={() => {setRole(undefined); setRoleAttempt(n => n+1);}}>Try again</button>}
          <button disabled={busy} onClick={signOut}>Sign out</button>
        </> : <>
          <h1>{reset ? 'Set a new password' : recovery ? 'Reset your password' : signup ? 'Create an account' : 'Sign in to ESGHub'}</h1>
          <p className="muted">{signup ? 'New accounts wait for an administrator to approve them.' : 'Private reporting workspace for approved HQ staff.'}</p>
          <form onSubmit={event => {event.preventDefault(); void authenticate(event.currentTarget);}}>
            {signup && <label>Your name<input name="name" type="text" autoComplete="name" required/></label>}
            {!reset && <label>Work email<input name="email" type="email" autoComplete="email" required/></label>}
            {(!recovery || reset) && <label>Password<input name="password" type="password"
              minLength={reset || signup ? 12 : undefined} maxLength={128} autoComplete={reset || signup ? 'new-password' : 'current-password'} required/></label>}
            <button className="primary" disabled={busy}>{busy ? 'Please wait…' : reset ? 'Save password' : recovery ? 'Send reset link' : signup ? 'Create account' : 'Sign in'}</button>
          </form>
          {!reset && <>
            <button className="link" disabled={busy} onClick={() => {setRecovery(!recovery); setSignup(false); setMessage('');}}>
              {recovery ? 'Back to sign in' : 'Forgot password?'}</button>
            {!recovery && <button className="link" disabled={busy} onClick={() => {setSignup(!signup); setMessage('');}}>
              {signup ? 'Back to sign in' : 'Create an account'}</button>}
          </>}
        </>}
      {message && <p role="status">{message}</p>}
    </div>
  </div>;
}

createRoot(document.getElementById('root')!).render(<StrictMode>{client ? <App client={client}/> :
  <div className="auth-shell"><div className="auth-card"><Brand/><h1>Connect ESGHub</h1>
    <p>Configure the Neon Auth and Data API HTTPS URLs, then restart the app.</p></div></div>
}</StrictMode>);
