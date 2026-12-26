import assert from 'node:assert/strict';
import {test} from 'node:test';

import {rulesFor} from '../../app/lib/config.ts';
import {commandLines, extract} from '../../app/lib/extract.ts';
import type {Event} from '../../app/lib/session.ts';

const shell = (command: string, output = '', failed = false): Event => ({
  role: 'bash',
  command,
  output,
  failed,
  n: 1,
});

const tool = (name: string, path: string): Event => ({
  role: 'tool',
  n: 1,
  result: 2,
  name,
  args: {path},
  command: '',
});

test('skips heredoc bodies, comments and failed or ambiguous commits', () => {
  assert.deepEqual(commandLines("# skip\ncat <<'EOF'\ngit commit -m ignored\nEOF\nnpm \\\ntest"), [
    "cat <<'EOF'",
    'npm  test',
  ]);

  const events = [
    shell('git commit -m first', '[main abcdef123456] First'),
    shell('git commit --message="next change"', '"hash": "123456789abc"'),
    shell('git commit -m plain'),
    shell('git commit -m plain'),
    shell('ls'),
    shell('git commit -m bad', '', true),
    shell('git commit --dry-run -m bad'),
    shell('git commit -m $subject'),
    shell('git commit'),
    shell('git commit -m bad && echo done'),
  ];

  assert.deepEqual(extract(events, rulesFor()).commits, [
    {subject: 'First', hash: 'abcdef1234'},
    {subject: 'next change', hash: '123456789a'},
    {subject: 'plain', hash: undefined},
  ]);
});

test('tracks distinct recent messages and successful file operations across summaries', () => {
  const first = extract(
    [
      tool('read', 'a'),
      tool('write', 'a'),
      tool('write', 'b'),
      tool('edit', 'b'),
      tool('edit', 'c'),
      tool('other', 'd'),
      {...tool('read', 'e'), failed: true} as Event,
    ],
    rulesFor(),
  );

  assert.deepEqual(first.files, {Read: ['a'], Modified: ['a', 'b', 'c']});

  const next = extract(
    [
      ...Array.from({length: 18}, (_, i): Event => ({
        role: 'user',
        n: i + 1,
        text: `message ${i}`,
      })),
      {role: 'user', n: 19, text: 'ok'},
      tool('read', 'other'),
    ],
    rulesFor(),
    first,
  );

  assert.equal(next.users.length, 15);
  assert.equal(next.users[0]?.n, 4);
  assert.deepEqual(first.files.Read, ['a']);
});

test('merges previously created files into the ten most recent changes without duplicates', () => {
  const previous = {
    files: {
      Modified: ['old', 'a', 'b'],
      Created: ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'],
      Read: [],
    },
    commits: [],
    users: [],
  };

  const next = extract([tool('write', 'j'), tool('edit', 'c')], rulesFor(), previous);
  assert.deepEqual(next.files.Modified, ['a', 'b', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'c']);
  assert.deepEqual(previous.files.Modified, ['old', 'a', 'b']);
});
