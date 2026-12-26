import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate} from 'node:timers/promises';

import type {
  ExtensionContext,
  SessionBeforeCompactEvent,
  SessionCompactEvent,
} from '@earendil-works/pi-coding-agent';

import {chooseCut, compact, notify} from '../../app/compact/handler.ts';
import {savedLines, type Previous} from '../../app/compact/transcript.ts';
import {rulesFor} from '../../app/lib/config.ts';
import {assistant, call, files, manager, project, result as reply, user} from '../helpers.ts';

test('cuts at turn boundaries without separating calls from results', () => {
  const rows = project(user('old'), user('next'), assistant(call('read', {})), reply('read', 'ok'));

  assert.equal(chooseCut([], 300), 0);
  assert.equal(chooseCut(project(user('only')), 300), 1);
  assert.equal(chooseCut(rows, 300), 1);
  const long = project(user('old'), user('large'), user('latest'));
  long.splice(1, 1, {...(long[1] as (typeof long)[number]), size: 2000});
  assert.equal(chooseCut(long, 600), 2);
  assert.equal(chooseCut(rows, 10), 4);
  assert.equal(chooseCut(rows, 3000), 1);
  assert.equal(chooseCut(project(user('old'), user('new'), reply('other', 'unpaired')), 300), 3);
  assert.equal(chooseCut(project(user('old'), user('work'), user('tail')), 600), 1);
});

test('compacts locally when smaller, carries local summaries forward and defers notifications', async t => {
  const {signal} = t;
  const ui = {notify: t.mock.fn()};

  const original = [
    user('important details '.repeat(4000)),
    assistant({type: 'text', text: 'original answer'}),
    user('keep this'),
  ];

  const sessionManager = manager(...original);

  const ctx = {
    sessionManager,
    hasUI: true,
    ui,
    getContextUsage: () => ({contextWindow: 32_000}),
  } as unknown as ExtensionContext;

  const event = {
    signal,
    preparation: {tokensBefore: 16_000, fileOps: files},
  } as SessionBeforeCompactEvent;

  const rules = rulesFor();
  const result = compact(event, ctx, rules);
  assert.ok(result.compaction);
  assert.equal(result.compaction.firstKeptEntryId, '3');
  assert.match(result.compaction.summary, /important details/u);
  const done = {fromExtension: true, compactionEntry: result.compaction} as SessionCompactEvent;
  notify(done, ctx);
  notify({...done, fromExtension: false}, ctx);
  await setImmediate();
  assert.equal(ui.notify.mock.callCount(), 1);
  assert.match(ui.notify.mock.calls[0]?.arguments[0], /kept 1\/2/u);
  const previous = {type: 'compaction', ...result.compaction} as Previous;
  assert.ok(savedLines(previous).some(line => line.text === 'original answer (#2)'));

  const history = manager(
    ...original,
    assistant({type: 'text', text: 'new answer'}),
    user('more work '.repeat(4000)),
    user('next'),
  );

  const projection = history.buildSessionProjection();
  const summary = {role: 'compactionSummary', summary: previous.summary};

  const resumed = {
    ...ctx,
    sessionManager: {
      ...history,
      buildSessionProjection: () => ({
        ...projection,
        messages: [
          {role: 'system', content: 'Instructions', timestamp: 1},
          summary,
          ...projection.messages.slice(2),
        ],
        entries: [{sourceEntry: previous, messages: [summary]}, ...projection.entries.slice(2)],
      }),
    },
  } as unknown as ExtensionContext;

  const next = compact(
    {...event, preparation: {...event.preparation, previousSummary: previous.summary}},
    resumed,
    rules,
  );

  assert.ok(next.compaction);
  const answers = savedLines(next.compaction as Previous).filter(line => line.role === 'assistant');

  assert.deepEqual(
    answers.map(line => line.text),
    ['original answer (#2)', 'new answer (#4)'],
  );

  notify({...done, compactionEntry: {...done.compactionEntry, tokensBefore: 0}}, ctx);
  await setImmediate();
  assert.doesNotMatch(ui.notify.mock.calls.at(-1)?.arguments[0], /%/u);
});

test('cancels when no model window or savings are available', t => {
  const event = {
    signal: t.signal,
    preparation: {tokensBefore: 0, fileOps: files},
  } as SessionBeforeCompactEvent;

  const ctx = {
    sessionManager: manager({role: 'bashExecution', excludeFromContext: true}, user('hi')),
    getContextUsage: () => null,
  } as unknown as ExtensionContext;

  assert.deepEqual(compact(event, ctx, rulesFor()), {cancel: true});

  assert.deepEqual(
    compact(event, {...ctx, model: {contextWindow: 1000}} as ExtensionContext, rulesFor()),
    {cancel: true},
  );
});
