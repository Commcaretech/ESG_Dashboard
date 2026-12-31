import assert from 'node:assert/strict';
import {test} from 'node:test';
import {callWithPermissionRetry} from '../src/importSave.ts';

test('42501 first-save failure is retried once and can succeed', async () => {
  let calls = 0;
  const result = await callWithPermissionRetry(async () => {
    calls++;
    return calls === 1
      ? {data: null, error: {code: '42501', message: 'Editor permission required'}}
      : {data: 12, error: null};
  });
  assert.equal(calls, 2);
  assert.equal(result.data, 12);
  assert.equal(result.error, null);
});

test('other errors and successes are not retried', async () => {
  let calls = 0;
  const failed = await callWithPermissionRetry(async () => {
    calls++;
    return {data: null, error: {code: '40001', message: 'changed'}};
  });
  assert.equal(calls, 1);
  assert.equal(failed.error?.code, '40001');

  calls = 0;
  const ok = await callWithPermissionRetry(async () => {
    calls++;
    return {data: 3, error: null};
  });
  assert.equal(calls, 1);
  assert.equal(ok.data, 3);
});

test('a second 42501 is returned, not retried again', async () => {
  let calls = 0;
  const result = await callWithPermissionRetry(async () => {
    calls++;
    return {data: null, error: {code: '42501', message: 'Editor permission required'}};
  });
  assert.equal(calls, 2);
  assert.equal(result.error?.code, '42501');
});
