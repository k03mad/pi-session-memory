import assert from 'node:assert/strict';
import {test} from 'node:test';

import {summarize} from '../../app/compact/summary.ts';
import {savedLines, type Previous} from '../../app/compact/transcript.ts';
import {rulesFor} from '../../app/lib/config.ts';
import {assistant, call, files, project, result, user} from '../helpers.ts';

test('preserves actionable details across consecutive summaries', () => {
  const rows = project(
    user('change colors'),
    assistant(call('write', {path: 'b'})),
    result('write', 'ok'),
    {
      role: 'bashExecution',
      command: 'git commit -m title',
      output: '[main abcdef1] title',
      exitCode: 0,
    },
    {role: 'bashExecution', command: 'git commit -m second', output: '', exitCode: 0},
  );

  const rules = rulesFor();

  const first = summarize(rows, files, 4000, rules);

  assert.ok(first);
  assert.match(first.summary, /Modified: b/u);
  assert.deepEqual(first.details.files, {Modified: ['b'], Read: []});
  assert.match(first.summary, /abcdef1: title/u);
  assert.match(first.summary, /change colors \(#1\)/u);

  const previous = first as Previous;

  assert.equal(savedLines(previous).length, 4);

  const next = summarize(project(user('continue please')), files, 4000, rules, previous);

  assert.ok(next);
  assert.match(next.summary, /Modified: b/u);
  assert.match(next.summary, /change colors/u);
  assert.match(next.summary, /continue please/u);
});

test('skips an empty transcript', () => {
  const rules = rulesFor();

  assert.equal(summarize([], files, 100, rules), undefined);
});

test('skips a summary that exceeds its budget', () => {
  const rules = rulesFor();

  assert.equal(summarize(project(user('hi')), files, 0, rules), undefined);
});
