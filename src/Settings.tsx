import {useCallback, useEffect, useState, type FormEvent} from 'react';
import type {ReportingClient} from './neon';
import {accountActions, accountDisplayName, accountStatus, actionLabel, actionRole, invitedRoleLabel, roleLabel, type Account, type AccountAction, type InvitedRole} from './accounts';

// A strong temporary password, generated in the browser and never shown
// or stored anywhere. The new person sets their own password from the
// reset link sent to their email, so the temporary value is never used.
function temporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*';
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return [...bytes].map(b => alphabet[b % alphabet.length]).join('');
}

export function SettingsPanel({client, notify, showCoverage, onShowCoverage}: {client: ReportingClient; notify: (message: string) => void; showCoverage: boolean; onShowCoverage: (value: boolean) => void}) {
  const {data: session} = client.auth.useSession();
  const currentUserId = session?.user.id;
  const [accounts, setAccounts] = useState<Account[]>();
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [confirmingId, setConfirmingId] = useState('');
  const [createName, setCreateName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createRole, setCreateRole] = useState<InvitedRole>('viewer');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');

  const load = useCallback(async () => {
    const {data, error} = await client.from('user_profiles').select('user_id,name,email,role,invited_role').order('email');
    if (error) setLoadError(true);
    else setAccounts((data ?? []) as Account[]);
  }, [client]);

  useEffect(() => {void load();}, [load]);

  async function createAccount(event: FormEvent) {
    event.preventDefault();
    const name = createName.trim();
    const email = createEmail.trim();
    const invited = createRole;
    setCreating(true);
    setFormError('');
    setNotice('');
    try {
      const {data, error} = await client.auth.signUp.email({email, password: temporaryPassword(), name});
      if (error) throw error;
      const newUserId = data?.user?.id;
      let rowSaved = false;
      if (newUserId) {
        // In the session case this insert runs as the new user, under the
        // self-register policy; without a session the admin is still
        // signed in and inserts the row directly.
        const {error: insertError} = await client.from('user_profiles')
          .insert({user_id: newUserId, email, name, role: 'pending', invited_role: invited});
        rowSaved = !insertError;
      }
      // The new person sets their own password from this link.
      let resetSent = true;
      try {
        await client.auth.requestPasswordReset({email, redirectTo: location.origin + '/'});
      } catch {
        resetSent = false;
      }
      const resetNote = resetSent ? 'They have been emailed a link to set their password.'
        : 'The password email could not be sent — ask them to use ‘Forgot password?’ on the sign-in screen.';
      const pendingNote = rowSaved ? '' : ' Their approval row will appear here after they first sign in.';
      setCreateName('');
      setCreateEmail('');
      setCreateRole('viewer');
      if (data && 'session' in data) {
        // The session now belongs to the new user. Sign out so the admin
        // signs back in as themself; the message survives via notify.
        await client.auth.signOut();
        notify(`Account created for ${name}. ${resetNote}${pendingNote} Sign in again to continue.`);
      } else {
        setNotice(`Account created for ${name}. ${resetNote}${pendingNote}`);
        await load();
      }
    } catch (error) {
      const detail = error && typeof error === 'object' && 'message' in error ? String(error.message) : '';
      setFormError(detail || 'The account could not be created.');
    } finally {
      setCreating(false);
    }
  }

  async function changeRole(account: Account, action: Exclude<AccountAction, 'remove'>) {
    const next = actionRole(action, account.invited_role);
    if (!next) return;
    setBusyId(account.user_id);
    setNotice('');
    const {error} = await client.from('user_profiles').update({role: next}).eq('user_id', account.user_id);
    if (error) setNotice(`Could not change ${accountDisplayName(account)} — ${error.message}`);
    else {
      setNotice(`${accountDisplayName(account)} is now ${roleLabel(next).toLowerCase()}.`);
      await load();
    }
    setBusyId('');
  }

  async function remove(account: Account) {
    setBusyId(account.user_id);
    setNotice('');
    const {error} = await client.from('user_profiles').delete().eq('user_id', account.user_id);
    if (error) setNotice(`Could not remove ${accountDisplayName(account)} — ${error.message}`);
    else {
      setNotice(`${accountDisplayName(account)} removed. They can no longer sign in to ESGHub.`);
      setConfirmingId('');
      await load();
    }
    setBusyId('');
  }

  if (loadError) return <p className="notice" role="alert">Accounts could not be loaded. Check that the Settings migration is installed, then reload.</p>;
  if (!accounts) return <div className="empty-state" role="status"><p>Loading accounts…</p></div>;
  return <>
    <section className="card section-card"><h2>Display</h2>
      <label className="checkbox-row"><input type="checkbox" checked={showCoverage} onChange={event => onShowCoverage(event.target.checked)}/><span>Show coverage counts</span></label>
      <p className="muted">Coverage counts — Partial 9/12, Reported, 97/223 — appear beside figures, on the overview cards and in the sidebar. They are hidden by default; turn them on to see how much of the report is recorded. The setting resets to hidden when the page is reloaded.</p>
    </section>
    <section className="card section-card"><h2>Create an account</h2>
      <p className="muted">The new person sets their own password from an emailed link. They appear below as waiting for approval, with the role you chose — approve them to let them in.</p>
      <form onSubmit={event => {void createAccount(event);}}>
        <label>Your name<input name="name" type="text" autoComplete="name" value={createName}
          onChange={event => setCreateName(event.target.value)} required/></label>
        <label>Work email<input name="email" type="email" autoComplete="email" value={createEmail}
          onChange={event => setCreateEmail(event.target.value)} required/></label>
        <label>Role<select name="role" value={createRole}
          onChange={event => setCreateRole(event.target.value as InvitedRole)}>
          <option value="viewer">Viewer — reads the report</option>
          <option value="editor">Editor — reads, enters and imports figures</option>
          <option value="admin">Admin — everything, plus manages accounts</option>
        </select></label>
        <button className="primary" disabled={creating}>{creating ? 'Please wait…' : 'Create account'}</button>
      </form>
      {formError && <p className="notice" role="alert">{formError}</p>}
    </section>
    <p className="muted">People can also sign up themselves from the sign-in screen — they appear here as waiting for approval, and an admin approves them. Viewers read the report, editors can also enter and import figures, admins can also manage accounts.</p>
    {notice && <p className="notice" role="status">{notice}</p>}
    {!accounts.length ? <div className="empty-state" role="status"><p>No accounts yet.</p></div> : <section className="card section-card">
      <div className="table-wrap"><table><thead><tr>
        <th className="col-field">Name</th><th className="col-source">Email</th><th className="col-coverage">Role</th><th className="col-coverage">Status</th><th className="col-action">Action</th>
      </tr></thead><tbody>
        {accounts.map(account => {
          const isSelf = account.user_id === currentUserId;
          const displayName = accountDisplayName(account);
          return <tr key={account.user_id}>
            <th scope="row">{displayName}{isSelf && <span className="badge badge--reported"> You</span>}</th>
            <td>{account.email ?? 'No email recorded'}</td>
            <td><span className="badge badge--centre">{roleLabel(account.role)}</span></td>
            <td><span className={'badge ' + (account.role === 'pending' ? 'badge--partial' : 'badge--reported')}>{accountStatus(account.role)}</span>{account.role === 'pending' && account.invited_role && <><br/><small className="muted">{invitedRoleLabel(account.invited_role)}</small></>}</td>
            <td className="settings-actions">{accountActions(account.role, isSelf).map(action => action === 'remove'
              ? confirmingId === account.user_id
                ? <span key={action}><button disabled={busyId === account.user_id} onClick={() => void remove(account)}>Confirm remove</button>{' '}
                  <button className="ghost" onClick={() => setConfirmingId('')}>Cancel</button></span>
                : <button key={action} disabled={busyId === account.user_id} onClick={() => setConfirmingId(account.user_id)}>Remove</button>
              : <button key={action} disabled={busyId === account.user_id}
                aria-label={`${actionLabel(action, account.invited_role)} ${displayName}`}
                onClick={() => void changeRole(account, action)}>{actionLabel(action, account.invited_role)}</button>)}
            </td>
          </tr>;
        })}
      </tbody></table></div>
    </section>}
    <p className="muted">Removing an account blocks its access to the dashboard. The sign-in itself still exists — delete it in Neon Auth to remove it entirely.</p>
  </>;
}
