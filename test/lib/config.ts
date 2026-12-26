import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

import {loadRules, rulesFor} from '../../app/lib/config.ts';

test('adds literal phrases to built-in rules and rejects malformed names', () => {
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

  for (const input of [null, 1, [], {vcs: 1}, {vcs: [false]}, {editTools: [' ']}]) {
    assert.throws(() => rulesFor(input), TypeError);
  }
});

test('distinguishes missing from invalid settings', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'memory-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  t.mock.property(process, 'env', {...process.env, PI_CODING_AGENT_DIR: dir});
  assert.deepEqual(await loadRules(), rulesFor());
  const file = path.join(dir, 'ext-config.json');
  await writeFile(file, '{');
  assert.equal(await loadRules(), undefined);
  await writeFile(file, '{}');
  assert.deepEqual(await loadRules(), rulesFor());
});
