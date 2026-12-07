export type AccountRole = 'viewer' | 'editor' | 'pending';

export interface Account {
  user_id: string;
  email: string | null;
  role: AccountRole;
}

export type AccountAction = 'approve' | 'make-editor' | 'make-viewer' | 'remove';

export function accountStatus(role: AccountRole) {
  return role === 'pending' ? 'Waiting for activation' : 'Active';
}

export function roleLabel(role: AccountRole) {
  return role === 'pending' ? 'Pending' : role === 'editor' ? 'Editor' : 'Viewer';
}

// The role an account moves to for an action. 'remove' deletes the row.
export function actionRole(action: AccountAction): AccountRole | null {
  return action === 'approve' ? 'viewer' : action === 'make-editor' ? 'editor'
    : action === 'make-viewer' ? 'viewer' : null;
}

export function actionLabel(action: AccountAction) {
  return action === 'approve' ? 'Approve as viewer' : action === 'make-editor' ? 'Make editor'
    : action === 'make-viewer' ? 'Make viewer' : 'Remove';
}

// What an editor may do to an account. Never to their own row: the
// database also refuses self-demotion and self-removal, so the last editor
// cannot lock every account out.
export function accountActions(role: AccountRole, isSelf: boolean): AccountAction[] {
  if (isSelf) return [];
  if (role === 'pending') return ['approve', 'remove'];
  if (role === 'viewer') return ['make-editor', 'remove'];
  return ['make-viewer', 'remove'];
}
