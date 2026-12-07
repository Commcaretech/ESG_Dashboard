import assert from 'node:assert/strict';
import {test} from 'node:test';
import {accountActions, accountStatus, actionLabel, actionRole, roleLabel} from '../src/accounts.ts';

test('account status and role labels', () => {
  assert.equal(accountStatus('pending'), 'Waiting for activation');
  assert.equal(accountStatus('viewer'), 'Active');
  assert.equal(accountStatus('editor'), 'Active');
  assert.equal(roleLabel('pending'), 'Pending');
  assert.equal(roleLabel('viewer'), 'Viewer');
  assert.equal(roleLabel('editor'), 'Editor');
});

test('account actions by role', () => {
  assert.deepEqual(accountActions('pending', false), ['approve', 'remove']);
  assert.deepEqual(accountActions('viewer', false), ['make-editor', 'remove']);
  assert.deepEqual(accountActions('editor', false), ['make-viewer', 'remove']);
});

test('an editor gets no actions on their own row', () => {
  assert.deepEqual(accountActions('pending', true), []);
  assert.deepEqual(accountActions('viewer', true), []);
  assert.deepEqual(accountActions('editor', true), []);
});

test('action roles and labels', () => {
  assert.equal(actionRole('approve'), 'viewer');
  assert.equal(actionRole('make-editor'), 'editor');
  assert.equal(actionRole('make-viewer'), 'viewer');
  assert.equal(actionRole('remove'), null);
  assert.equal(actionLabel('approve'), 'Approve as viewer');
  assert.equal(actionLabel('make-editor'), 'Make editor');
  assert.equal(actionLabel('make-viewer'), 'Make viewer');
  assert.equal(actionLabel('remove'), 'Remove');
});
