import assert from 'node:assert/strict';
import {test} from 'node:test';

import {rulesFor} from '../../app/lib/config.ts';
import {
  clip,
  displayText,
  eventsOf,
  history,
  textOf,
  type Manager,
  type Message,
} from '../../app/lib/session.ts';
import {assistant, call, manager, project, result, user} from '../helpers.ts';

test('preserves stable references across branch gaps and omits the current recall turn', () => {
  const entries = [
    {type: 'message', id: 's', message: {role: 'system'}},
    {type: 'message', id: '1', message: user('old')},
    {type: 'message', id: '2', message: user('abandoned')},
    {type: 'custom_message', id: '3', customType: 'side', content: 'note'},
    {type: 'message', id: '4', message: {role: 'bashExecution', excludeFromContext: true}},
    {type: 'message', id: '5', message: user('current')},
    {type: 'message', id: '6', message: assistant(call('recall'))},
  ];

  const api = {
    getEntries: () => entries,
    getBranch: () => entries.filter(e => e.id !== '2'),
  } as unknown as Manager;

  assert.deepEqual(
    history(api, true).map(r => [r.n, r.role]),
    [
      [1, 'user'],
      [3, 'extension:side'],
    ],
  );

  assert.deepEqual(
    history(api).map(r => r.n),
    [1, 3, 5, 6],
  );

  assert.equal(history(manager(assistant(call('recall'))), true).length, 1);
});

test('links nested calls and errors, hides skill bodies, private shell output and disabled summaries', () => {
  const rows = project(
    user('<skill name="abc">hidden</skill>'),
    user([{type: 'image'}]),
    user([]),
    user(''),
    {role: 'system'},
    {role: 'branchSummary', summary: 'previous'},
    ...['short', false, undefined].map(summary => ({
      role: 'custom',
      customType: 'app',
      details: summary === undefined ? {} : {summary},
      content: 'note',
    })),
    {role: 'bashExecution', excludeFromContext: true},
    {role: 'bashExecution', command: 'date', output: 'today', exitCode: 0},
    assistant(
      {type: 'text', text: 'intro'},
      call('bash', {command: 'npm test'}),
      call('read', {path: 'a'}),
    ),
    result('bash', 'failed', {isError: true, nestedCalls: {calls: [{name: 'read', status: 'ok'}]}}),
    result('read', 'file'),
    result('other', 'unpaired'),
  );

  const events = eventsOf(rows, rulesFor());

  assert.deepEqual(
    events.map(e => e.role),
    [
      'user',
      'user',
      'branch',
      'extension:app',
      'extension:app',
      'bash',
      'assistant',
      'tool',
      'tool',
    ],
  );

  assert.equal(events[0]?.role === 'user' && events[0].text, '[skill: abc]');
  const bash = events.at(-2);
  assert.ok(bash?.role === 'tool');
  assert.ok(bash.failed);
  assert.equal(bash.output, 'failed');
  assert.equal(bash.nested?.[0]?.name, 'read');
  assert.equal(bash.result, 13);
  const empty = {role: 'branchSummary'} as Message;
  assert.equal(textOf(empty), '');
  assert.equal(displayText(empty), '');
  assert.equal(clip('a😀bc', 3), 'a…');
});
