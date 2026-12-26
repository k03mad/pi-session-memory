import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Script} from 'node:vm';

import {history} from '../../app/lib/session.ts';
import {search} from '../../app/recall/search.ts';
import {assistant, call, manager, result, user} from '../helpers.ts';

const searchHistory = (): ReturnType<typeof history> => {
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

  return rows;
};

test('excludes recall calls and their results', () => {
  const rows = searchHistory();

  assert.equal(search(rows, 'hidden').total, 0);
});

test('ranks matches across literal and regex terms', () => {
  const rows = searchHistory();

  assert.equal(search(rows, 'blu[e] missing').results[0]?.n, 2);
  assert.ok(search(rows, 'needle blue').total > 0);
  assert.equal(search(rows, 'needle blu[e]').results[0]?.n, 2);
});

test('skips generated data', () => {
  const rows = searchHistory();

  assert.equal(search(rows, 'A9z').total, 0);
});

test('searches replacement text inside edits', () => {
  const rows = searchHistory();

  assert.equal(search(rows, 'replacement').results[0]?.n, 7);
});

test('matches across shell command and output', () => {
  const rows = searchHistory();

  assert.equal(search(rows, 'git.*status').total, 1);
});

test('shows nearby lines around the match', () => {
  const rows = searchHistory();

  const excerpt = search(rows, 'needle').results.find(row => row.n === 1)?.text ?? '';

  assert.match(excerpt, /second\nthird\n…/u);
  assert.doesNotMatch(excerpt, /first/u);
});

for (const term of ['[', '(a+)+', 'missing words']) {
  test(`returns no results for ${term}`, () => {
    const rows = searchHistory();

    assert.equal(search(rows, term).total, 0);
  });
}

test('keeps message references and stable ties when mixing regex and literal terms', () => {
  const rows = history(manager(user('blue'), user('skip'), user('blue red'), user('blue red')));
  const branch = rows.filter(row => row.n !== 2);

  const matches = search(branch, 'r[e]d blue');

  assert.deepEqual(matches.results, [
    {n: 3, role: 'user', text: 'blue red'},
    {n: 4, role: 'user', text: 'blue red'},
    {n: 1, role: 'user', text: 'blue'},
  ]);
});

test('ignores duplicate search terms', () => {
  const rows = history(manager(user('blue'), user('skip'), user('blue red'), user('blue red')));
  const branch = rows.filter(row => row.n !== 2);

  const matches = search(branch, 'r[e]d blue');

  assert.deepEqual(search(branch, 'r[e]d blue blue'), matches);
});

test('returns no matches for a blank query', () => {
  const rows = history(manager(user('blue'), user('skip'), user('blue red'), user('blue red')));

  const branch = rows.filter(row => row.n !== 2);

  assert.deepEqual(search(branch, '   '), {total: 0, results: []});
});

test('returns no matches for an empty history', () => {
  assert.deepEqual(search([], 'no matches'), {total: 0, results: []});
});

test('honors cancellation before searching', () => {
  const rows = history(manager(user('first')));

  assert.throws(() => search(rows, 'first', AbortSignal.abort()), {name: 'AbortError'});
});

test('stops at the overall deadline', t => {
  const rows = history(manager(user('first')));
  const now = t.mock.method(Date, 'now', () => 4000);
  now.mock.mockImplementationOnce(() => 0);

  assert.throws(() => search(rows, 'first'), /more specific/u);
});

test('limits regex execution to the remaining budget', t => {
  const rows = history(manager(user('first')));
  const now = t.mock.method(Date, 'now', () => 4000);

  const vm = t.mock.method(Script.prototype, 'runInNewContext', () => {
    throw Object.assign(new Error('timeout'), {code: 'ERR_SCRIPT_EXECUTION_TIMEOUT'});
  });

  now.mock.mockImplementationOnce(() => 3000);

  assert.throws(() => search(rows, 'first.*'), /Simplify/u);
  assert.deepEqual(vm.mock.calls[0]?.arguments[1], {timeout: 2000});
});

test('propagates unrelated VM errors', t => {
  const rows = history(manager(user('first')));

  const vm = t.mock.method(Script.prototype, 'runInNewContext', () => {
    throw Object.assign(new Error('timeout'), {code: 'ERR_SCRIPT_EXECUTION_TIMEOUT'});
  });

  vm.mock.mockImplementation(() => {
    throw new Error('Other');
  });

  assert.throws(() => search(rows, 'first.*'), /Other/u);
});
