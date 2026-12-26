import assert from 'node:assert/strict';
import {test} from 'node:test';

import {recall, type Args} from '../../app/recall/tool.ts';
import {assistant, call, manager, result, user} from '../helpers.ts';

const api = manager(
  user('hello'),
  assistant(
    call('read', {path: 'a'}),
    call('edit', {
      path: 'src/file',
      edits: [{oldText: 'a', newText: 'b'}, {newText: 'c'}, {oldText: 'd'}],
    }),
    call('write', {paths: ['src/file', 'other/file'], content: 'new'}),
    call('edit', {edits: [{}]}),
  ),
  result('read', 'x'.repeat(4100)),
  result('edit', 'ok', {isError: true}),
  user([{type: 'image', mimeType: 'image/png'}]),
  {role: 'bashExecution', command: 'date', output: 'today'},
  result('code', 'done', {nestedCalls: {calls: [{name: 'read', status: 'ok'}]}}),
  assistant({type: 'text', text: 'done'}),
);

const text = (args: Args): string => {
  const [part] = recall(args, api).content;
  assert.equal(part?.type, 'text');
  return part.text;
};

test('distinguishes previews, expansions with related tool results and exact file edits', () => {
  assert.match(text({range: [1, 1]}), /1 message\n\n#1 \[user\] hello/u);
  const preview = text({range: [1, 8]});
  assert.match(preview, /image: image\/png/u);
  assert.match(preview, /\$ date/u);
  assert.match(preview, /read \[ok\]/u);
  assert.match(preview, /edit \(error\)/u);
  assert.ok(!preview.includes('x'.repeat(700)));
  const expanded = text({expand: [2, 2]});
  assert.match(expanded, /expand:\[3\]/u);
  assert.match(expanded, /edit \(error\)/u);
  assert.match(text({query: String.raw`#2:src\file`}), /Before:\na\nAfter:\nb[\s\S]*Tool: write/u);
  assert.match(text({query: '#2:other/'}), /other\/file/u);
  assert.match(text({query: 'hello'}), /1 match/u);
  assert.equal(text({query: 'absent'}), '0 matches');
});

test('rejects invalid modes, ambiguous files and missing messages or pages', () => {
  for (const args of [
    {},
    {query: ' '},
    {range: []},
    {range: [1]},
    {query: 'x', range: [1, 2]},
    {query: '#2:file'},
    {query: '#3:none'},
    {query: '#7:a'},
    {query: '#99:a'},
    {expand: [99]},
    {range: [1, 2], page: 2},
  ]) {
    assert.throws(() => text(args));
  }

  assert.throws(() => recall({query: 'x'}, api, AbortSignal.abort()), {name: 'AbortError'});
});

test('caps matches and paginates large text without splitting UTF-8 characters', () => {
  const many = manager(...Array.from({length: 55}, () => user('match')));
  const page = recall({query: 'match'}, many);
  assert.match(page.details.status, /55 matches · showing 50 · page 1\/10/u);
  const long = manager(user(`start\nx${'😀'.repeat(40_000)}`));
  const first = recall({expand: [1]}, long);
  assert.match(first.details.status, /page 1\//u);
  const [second] = recall({expand: [1], page: 2}, long).content;
  assert.equal(second?.type, 'text');
  assert.match(second.text, /😀/u);
  assert.doesNotMatch(second.text, /�/u);
});
