import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

import {loadRules, rulesFor} from '../../app/lib/config.ts';

test('adds literal phrases to built-in rules', () => {
  const rules = rulesFor({
    vcs: ['Arc'],
    buildCommands: ['a.b check'],
    workflowCommands: ['Work task'],
    groupById: ['task'],
    editTools: [' Patch '],
    readTools: ['cat'],
    shellTools: ['sh'],
  });

  assert.ok(rules.commit.test('arc commit'));
  assert.ok(rules.edit.has('patch'));
  assert.ok(rules.workflow.test('work task'));
  assert.ok(rules.build.test('a.b   check'));
  assert.ok(!rules.build.test('axb check'));
  assert.equal(rules.groupById[1]?.exec('task=123')?.[1], '123');
});

for (const input of [null, 1, [], {vcs: 1}, {vcs: [false]}, {editTools: [' ']}]) {
  test(`rejects malformed rules ${JSON.stringify(input)}`, () => {
    assert.throws(() => rulesFor(input), TypeError);
  });
}

test('uses defaults when the settings file is missing', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'memory-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  t.mock.property(process, 'env', {...process.env, PI_CODING_AGENT_DIR: dir});

  assert.deepEqual(await loadRules(), rulesFor());
});

test('reports malformed JSON', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'memory-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  t.mock.property(process, 'env', {...process.env, PI_CODING_AGENT_DIR: dir});
  const file = path.join(dir, 'ext-config.json');

  await writeFile(file, '{');

  assert.equal(await loadRules(), undefined);
});

test('uses defaults for an empty configuration', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'memory-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  t.mock.property(process, 'env', {...process.env, PI_CODING_AGENT_DIR: dir});
  const file = path.join(dir, 'ext-config.json');

  await writeFile(file, '{}');

  assert.deepEqual(await loadRules(), rulesFor());
});
