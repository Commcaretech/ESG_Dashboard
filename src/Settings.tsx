import {useCallback, useEffect, useState} from 'react';
import type {ReportingClient} from './neon';
import {accountActions, accountStatus, actionLabel, actionRole, roleLabel, type Account, type AccountAction} from './accounts';

export function SettingsPanel({client}: {client: ReportingClient}) {
  const {data: session} = client.auth.useSession();
  const currentUserId = session?.user.id;
  const [accounts, setAccounts] = useState<Account[]>();
  const [loadError, setLoadError] = useState(false);
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState('');
  const [confirmingId, setConfirmingId] = useState('');

  const load = useCallback(async () => {
    const {data, error} = await client.from('user_profiles').select('user_id,email,role').order('email');
    if (error) setLoadError(true);
    else setAccounts((data ?? []) as Account[]);
  }, [client]);

  useEffect(() => {void load();}, [load]);

  async function changeRole(account: Account, role: Exclude<AccountAction, 'remove'>) {
    const next = actionRole(role);
    if (!next) return;
    setBusyId(account.user_id);
    setNotice('');
    const {error} = await client.from('user_profiles').update({role: next}).eq('user_id', account.user_id);
    if (error) setNotice(`Could not change ${account.email ?? 'this account'} — ${error.message}`);
    else {
      setNotice(`${account.email ?? 'Account'} is now ${roleLabel(next).toLowerCase()}.`);
      await load();
    }
    setBusyId('');
  }

  async function remove(account: Account) {
    setBusyId(account.user_id);
    setNotice('');
    const {error} = await client.from('user_profiles').delete().eq('user_id', account.user_id);
    if (error) setNotice(`Could not remove ${account.email ?? 'this account'} — ${error.message}`);
    else {
      setNotice(`${account.email ?? 'Account'} removed. They can no longer sign in to ESGHub.`);
      setConfirmingId('');
      await load();
    }
    setBusyId('');
  }

  if (loadError) return <p className="notice" role="alert">Accounts could not be loaded. Check that the Settings migration is installed, then reload.</p>;
  if (!accounts) return <div className="empty-state" role="status"><p>Loading accounts…</p></div>;
  return <>
    <p className="muted">New accounts appear here as waiting for activation after they sign up. Approving someone as a viewer lets them read the report; editors can also enter and import figures.</p>
    {notice && <p className="notice" role="status">{notice}</p>}
    {!accounts.length ? <div className="empty-state" role="status"><p>No accounts yet.</p></div> : <section className="card section-card">
      <div className="table-wrap"><table><thead><tr>
        <th>Account</th><th>Role</th><th>Status</th><th>Action</th>
      </tr></thead><tbody>
        {accounts.map(account => {
          const isSelf = account.user_id === currentUserId;
          return <tr key={account.user_id}>
            <th scope="row">{account.email ?? 'No email recorded'}{isSelf && <span className="badge badge--reported"> You</span>}</th>
            <td>{roleLabel(account.role)}</td>
            <td>{accountStatus(account.role)}</td>
            <td>{accountActions(account.role, isSelf).map(action => action === 'remove'
              ? confirmingId === account.user_id
                ? <span key={action}><button disabled={busyId === account.user_id} onClick={() => void remove(account)}>Confirm remove</button>{' '}
                  <button className="ghost" onClick={() => setConfirmingId('')}>Cancel</button></span>
                : <button key={action} disabled={busyId === account.user_id} onClick={() => setConfirmingId(account.user_id)}>Remove</button>
              : <button key={action} disabled={busyId === account.user_id}
                aria-label={`${actionLabel(action)} ${account.email ?? ''}`}
                onClick={() => void changeRole(account, action)}>{actionLabel(action)}</button>)}
            </td>
          </tr>;
        })}
      </tbody></table></div>
    </section>}
    <p className="muted">Removing an account blocks its access to the dashboard. The sign-in itself still exists — delete it in Neon Auth to remove it entirely.</p>
  </>;
}
