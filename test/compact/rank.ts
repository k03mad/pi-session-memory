import assert from 'node:assert/strict';
import {test} from 'node:test';

import {select} from '../../app/compact/rank.ts';
import {rulesFor} from '../../app/lib/config.ts';
import {eventsOf, type Event} from '../../app/lib/session.ts';
import {files, project, user, assistant, call, result} from '../helpers.ts';

const shell = (command: string): Event => ({
  role: 'bash',
  n: 1,
  command,
  output: '',
  failed: false,
});

test('groups old workflow checks without displacing the latest events', () => {
  const rules = rulesFor();

  const events = eventsOf(
    project(
      user('help me'),
      assistant(
        {type: 'text', text: 'analysis'},
        call('read', {path: 'a'}),
        call('edit', {path: 'c'}),
        call('bash', {command: 'npm test'}),
      ),
      result('bash', 'fail', {isError: true}),
      {role: 'branchSummary', summary: 'previous'},
      assistant({type: 'text', text: 'answer '.repeat(40)}),
      user('more'),
    ),
    rules,
  );

  events.push(
    shell('npm test'),
    shell('pwd'),
    shell('gh pr checks 7'),
    shell('gh pr view 7'),
    ...Array.from({length: 20}, (_, i) => shell(`echo ${i}`)),
  );

  const lines = select(events, files, 5000, [{role: 'user', text: 'before'}], rules);

  assert.equal(lines[0]?.text, 'before');
  assert.equal(lines.filter(l => l.text.includes('gh pr')).length, 1);
  assert.match(lines.at(-1)?.text ?? '', /echo 19/u);
});

test('returns no lines when the budget is too small', () => {
  const rules = rulesFor();

  const events = eventsOf(
    project(
      user('help me'),
      assistant(
        {type: 'text', text: 'analysis'},
        call('read', {path: 'a'}),
        call('edit', {path: 'c'}),
        call('bash', {command: 'npm test'}),
      ),
      result('bash', 'fail', {isError: true}),
      {role: 'branchSummary', summary: 'previous'},
      assistant({type: 'text', text: 'answer '.repeat(40)}),
      user('more'),
    ),
    rules,
  );

  const lines = select(events, files, 5000, [{role: 'user', text: 'before'}], rules);

  assert.deepEqual(select(events, files, 2, lines, rules), []);
});

test('caps the transcript at 120 lines', () => {
  const rules = rulesFor();

  const many = Array.from({length: 150}, (_, i) => shell(`action ${i}`));

  assert.equal(select(many, files, 50_000, [], rules).length, 120);
});

test('fills the remaining slots with the newest saved lines in chronological order', () => {
  const previous = Array.from({length: 120}, (_, i) => ({role: 'user', text: `old ${i}`}));

  const lines = select([shell('build')], files, 50_000, previous, rulesFor());

  assert.equal(lines.length, 120);
  assert.deepEqual(lines.slice(0, -1), previous.slice(1));
  assert.equal(lines.at(-1)?.text, '$ build (#1)');
});
