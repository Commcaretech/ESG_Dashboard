import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DEFAULT_SHOW_COVERAGE} from '../src/preferences.ts';

// Coverage counts are hidden by default: an admin turns them on in
// Settings for the session. The setting is session state, like the centre
// selection — it resets to off on every load and is stored nowhere.
test('coverage counts default to hidden', () => {
  assert.equal(DEFAULT_SHOW_COVERAGE,false);
});
