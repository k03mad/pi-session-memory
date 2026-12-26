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

test('labels a single-message range', () => {
  assert.match(text({range: [1, 1]}), /1 message\n\n#1 \[user\] hello/u);
});

test('previews a range without full tool output', () => {
  const preview = text({range: [1, 8]});

  assert.match(preview, /image: image\/png/u);
  assert.match(preview, /\$ date/u);
  assert.match(preview, /read \[ok\]/u);
  assert.match(preview, /edit \(error\)/u);
  assert.ok(!preview.includes('x'.repeat(700)));
});

test('links expanded messages to their tool results', () => {
  const expanded = text({expand: [2, 2]});

  assert.match(expanded, /expand:\[3\]/u);
  assert.match(expanded, /edit \(error\)/u);
});

test('retrieves edits by exact file reference', () => {
  assert.match(text({query: String.raw`#2:src\file`}), /Before:\na\nAfter:\nb[\s\S]*Tool: write/u);
  assert.match(text({query: '#2:other/'}), /other\/file/u);
});

test('labels a single search match', () => {
  assert.match(text({query: 'hello'}), /1 match/u);
});

test('reports an empty search', () => {
  assert.equal(text({query: 'absent'}), '0 matches');
});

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
  test(`rejects recall request ${JSON.stringify(args)}`, () => {
    assert.throws(() => text(args));
  });
}

test('honors cancellation', () => {
  assert.throws(() => recall({query: 'x'}, api, AbortSignal.abort()), {name: 'AbortError'});
});

test('caps the displayed search results', () => {
  const many = manager(...Array.from({length: 55}, () => user('match')));

  const page = recall({query: 'match'}, many);

  assert.match(page.details.status, /55 matches · showing 50 · page 1\/10/u);
});

test('paginates without splitting UTF-8 characters', () => {
  const long = manager(user(`start\nx${'😀'.repeat(40_000)}`));

  const first = recall({expand: [1]}, long);

  assert.match(first.details.status, /page 1\//u);

  const [second] = recall({expand: [1], page: 2}, long).content;

  assert.equal(second?.type, 'text');
  assert.match(second.text, /😀/u);
  assert.doesNotMatch(second.text, /�/u);
});
