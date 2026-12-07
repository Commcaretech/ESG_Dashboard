import assert from 'node:assert/strict';
import {test} from 'node:test';
import {accountActions, accountDisplayName, accountStatus, actionLabel, actionRole, invitedRoleLabel, roleLabel} from '../src/accounts.ts';

test('account status and role labels', () => {
  assert.equal(accountStatus('pending'), 'Waiting for approval');
  assert.equal(accountStatus('viewer'), 'Active');
  assert.equal(accountStatus('editor'), 'Active');
  assert.equal(accountStatus('admin'), 'Active');
  assert.equal(roleLabel('pending'), 'Pending');
  assert.equal(roleLabel('viewer'), 'Viewer');
  assert.equal(roleLabel('editor'), 'Editor');
  assert.equal(roleLabel('admin'), 'Admin');
  assert.equal(invitedRoleLabel('admin'), 'Invited as Admin');
  assert.equal(invitedRoleLabel('viewer'), 'Invited as Viewer');
  assert.equal(invitedRoleLabel(null), '');
});

test('account actions by role', () => {
  assert.deepEqual(accountActions('pending', false), ['approve', 'remove']);
  assert.deepEqual(accountActions('viewer', false), ['make-editor', 'make-admin', 'remove']);
  assert.deepEqual(accountActions('editor', false), ['make-viewer', 'make-admin', 'remove']);
  assert.deepEqual(accountActions('admin', false), ['make-viewer', 'make-editor', 'remove']);
});

test('an admin gets no actions on their own row', () => {
  assert.deepEqual(accountActions('pending', true), []);
  assert.deepEqual(accountActions('viewer', true), []);
  assert.deepEqual(accountActions('editor', true), []);
  assert.deepEqual(accountActions('admin', true), []);
});

test('action roles and labels', () => {
  assert.equal(actionRole('approve'), 'viewer');
  assert.equal(actionRole('approve', 'editor'), 'editor');
  assert.equal(actionRole('approve', 'admin'), 'admin');
  assert.equal(actionRole('approve', null), 'viewer');
  assert.equal(actionRole('make-viewer'), 'viewer');
  assert.equal(actionRole('make-editor'), 'editor');
  assert.equal(actionRole('make-admin'), 'admin');
  assert.equal(actionRole('remove'), null);
  assert.equal(actionLabel('approve'), 'Approve as Viewer');
  assert.equal(actionLabel('approve', 'admin'), 'Approve as Admin');
  assert.equal(actionLabel('make-viewer'), 'Make viewer');
  assert.equal(actionLabel('make-editor'), 'Make editor');
  assert.equal(actionLabel('make-admin'), 'Make admin');
  assert.equal(actionLabel('remove'), 'Remove');
});

test('display name prefers the recorded name over the email', () => {
  assert.equal(accountDisplayName({name: 'Winnie', email: 'winnie@tzuchi.org.sg'}), 'Winnie');
  assert.equal(accountDisplayName({name: '  ', email: 'winnie@tzuchi.org.sg'}), 'winnie@tzuchi.org.sg');
  assert.equal(accountDisplayName({name: null, email: 'winnie@tzuchi.org.sg'}), 'winnie@tzuchi.org.sg');
  assert.equal(accountDisplayName({name: null, email: null}), 'No name recorded');
});
