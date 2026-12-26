import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';

import memory from '../app/index.ts';

import {assistant, call, files, manager, result as reply, user} from './helpers.ts';

test('falls back to local rules, cancels broken compaction and registers a usable recall tool', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'memory-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  t.mock.property(process, 'env', {...process.env, PI_CODING_AGENT_DIR: dir});
  const on = t.mock.fn();
  const registerTool = t.mock.fn();
  memory({on, registerTool} as unknown as ExtensionAPI);
  const notify = t.mock.fn();
  const ctx = {hasUI: true, ui: {notify}, sessionManager: manager(user('old'))};
  const start = on.mock.calls.find(c => c.arguments[0] === 'session_start')?.arguments[1];

  const compact = on.mock.calls.find(c => c.arguments[0] === 'session_before_compact')
    ?.arguments[1];

  await start({}, ctx);
  const file = path.join(dir, 'ext-config.json');

  const history = manager(
    user('work '.repeat(8000)),
    assistant(call('patch', {path: 'custom.ts'})),
    reply('patch', 'ok'),
    user('tail'),
  );

  const event = {signal: t.signal, preparation: {tokensBefore: 10_000, fileOps: files}};

  const summarize = (): string => {
    const response = compact(event, {
      ...ctx,
      sessionManager: history,
      getContextUsage: () => ({contextWindow: 32_000}),
    });

    assert.ok(response.compaction);
    return response.compaction.summary;
  };

  await writeFile(file, JSON.stringify({'session-memory': {editTools: ['patch']}}));
  await start({}, ctx);
  assert.match(summarize(), /Modified: custom\.ts/u);
  assert.equal(notify.mock.callCount(), 0);
  await writeFile(file, '{');
  await start({}, ctx);
  assert.doesNotMatch(summarize(), /Modified: custom\.ts/u);
  assert.equal(notify.mock.callCount(), 1);
  assert.match(notify.mock.calls[0]?.arguments[0], /Using defaults/u);
  assert.deepEqual(compact({}, ctx), {cancel: true});
  assert.deepEqual(compact({signal: AbortSignal.abort()}, ctx), {cancel: true});
  assert.equal(notify.mock.callCount(), 2);
  const tool = registerTool.mock.calls[0]?.arguments[0];
  assert.equal(tool.name, 'recall');
  const result = await tool.execute('id', {query: 'old'}, t.signal, undefined, ctx);
  assert.equal(result.details.status, '1 match');
});
