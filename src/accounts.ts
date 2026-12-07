export type AccountRole = 'viewer' | 'editor' | 'admin' | 'pending';

// The role an admin chose when creating the account. A pending account
// waits for approval; Approve applies this role, or viewer if none was set.
export type InvitedRole = 'viewer' | 'editor' | 'admin';

export interface Account {
  user_id: string;
  name: string | null;
  email: string | null;
  role: AccountRole;
  invited_role: InvitedRole | null;
}

export type AccountAction = 'approve' | 'make-viewer' | 'make-editor' | 'make-admin' | 'remove';

export function accountStatus(role: AccountRole) {
  return role === 'pending' ? 'Waiting for approval' : 'Active';
}

export function invitedRoleLabel(invited: InvitedRole | null) {
  return invited ? `Invited as ${roleLabel(invited)}` : '';
}

export function roleLabel(role: AccountRole | InvitedRole) {
  return role === 'pending' ? 'Pending' : role === 'admin' ? 'Admin'
    : role === 'editor' ? 'Editor' : 'Viewer';
}

// The role an account moves to for an action. 'remove' deletes the row.
// Approve applies the invited role, or viewer when none was chosen.
export function actionRole(action: AccountAction, invited?: InvitedRole | null): AccountRole | null {
  return action === 'approve' ? (invited ?? 'viewer') : action === 'make-viewer' ? 'viewer'
    : action === 'make-editor' ? 'editor' : action === 'make-admin' ? 'admin' : null;
}

export function actionLabel(action: AccountAction, invited?: InvitedRole | null) {
  return action === 'approve' ? `Approve as ${roleLabel(invited ?? 'viewer')}`
    : action === 'make-viewer' ? 'Make viewer' : action === 'make-editor' ? 'Make editor'
    : action === 'make-admin' ? 'Make admin' : 'Remove';
}

// What an admin may do to an account. Never to their own row: the
// database also refuses self-demotion and self-removal, so the last admin
// cannot lock every account out.
export function accountActions(role: AccountRole, isSelf: boolean): AccountAction[] {
  if (isSelf) return [];
  if (role === 'pending') return ['approve', 'remove'];
  if (role === 'viewer') return ['make-editor', 'make-admin', 'remove'];
  if (role === 'editor') return ['make-viewer', 'make-admin', 'remove'];
  return ['make-viewer', 'make-editor', 'remove'];
}

// Display name for the list: the recorded name, else the email.
export function accountDisplayName(account: Pick<Account, 'name' | 'email'>) {
  return account.name?.trim() ? account.name : (account.email ?? 'No name recorded');
}
