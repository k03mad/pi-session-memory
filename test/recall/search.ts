import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Script} from 'node:vm';

import {history} from '../../app/lib/session.ts';
import {search} from '../../app/recall/search.ts';
import {assistant, call, manager, result, user} from '../helpers.ts';

test('ranks keywords and regex terms, shows surrounding lines and omits generated data and recall itself', () => {
  const rows = history(
    manager(
      user(`first\nsecond\nthird\n${'x'.repeat(500)} needle\nlast`),
      user('needle blue blue'),
      user('A9z'.repeat(500)),
      assistant(call('recall', {query: 'hidden'})),
      result('recall', 'hidden'),
      {role: 'bashExecution', command: 'git', output: 'status'},
      assistant(
        call('edit', {edits: [{newText: 'replacement', length: 1}], body: 'a'.repeat(3000)}),
      ),
      result('code', '', {nestedCalls: {calls: [{name: 'read', status: 'ok'}]}}),
    ),
  );

  assert.equal(search(rows, 'hidden').total, 0);
  assert.equal(search(rows, 'blu[e] missing').results[0]?.n, 2);
  assert.ok(search(rows, 'needle blue').total > 0);
  assert.equal(search(rows, 'A9z').total, 0);
  assert.equal(search(rows, 'needle blu[e]').results[0]?.n, 2);
  assert.equal(search(rows, 'replacement').results[0]?.n, 7);
  assert.equal(search(rows, 'git.*status').total, 1);
  const excerpt = search(rows, 'needle').results.find(row => row.n === 1)?.text ?? '';
  assert.match(excerpt, /second\nthird\n…/u);
  assert.doesNotMatch(excerpt, /first/u);

  for (const term of ['[', '(a+)+', 'missing words']) {
    assert.equal(search(rows, term).total, 0);
  }
});

test('keeps message references and stable ties when mixing regex and literal terms', () => {
  const rows = history(manager(user('blue'), user('skip'), user('blue red'), user('blue red')));
  const branch = rows.filter(row => row.n !== 2);
  const matches = search(branch, 'r[e]d blue');

  assert.deepEqual(matches.results, [
    {n: 3, role: 'user', text: 'blue red'},
    {n: 4, role: 'user', text: 'blue red'},
    {n: 1, role: 'user', text: 'blue'},
  ]);

  assert.deepEqual(search(branch, 'r[e]d blue blue'), matches);
  assert.deepEqual(search(branch, '   '), {total: 0, results: []});
  assert.deepEqual(search([], 'no matches'), {total: 0, results: []});
});

test('checks cancellation, overall deadline and VM timeouts separately', t => {
  const rows = history(manager(user('first')));
  assert.throws(() => search(rows, 'first', AbortSignal.abort()), {name: 'AbortError'});
  const now = t.mock.method(Date, 'now', () => 4000);
  now.mock.mockImplementationOnce(() => 0);
  assert.throws(() => search(rows, 'first'), /more specific/u);

  const vm = t.mock.method(Script.prototype, 'runInNewContext', () => {
    throw Object.assign(new Error('timeout'), {code: 'ERR_SCRIPT_EXECUTION_TIMEOUT'});
  });

  now.mock.mockImplementationOnce(() => 3000);
  assert.throws(() => search(rows, 'first.*'), /Simplify/u);
  assert.deepEqual(vm.mock.calls[0]?.arguments[1], {timeout: 2000});

  vm.mock.mockImplementation(() => {
    throw new Error('Other');
  });

  assert.throws(() => search(rows, 'first.*'), /Other/u);
});
