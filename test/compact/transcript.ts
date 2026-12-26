import assert from 'node:assert/strict';
import {test} from 'node:test';

import {formatEvent, transcript} from '../../app/compact/transcript.ts';

test('keeps the exact word budget and trailing punctuation across Unicode boundaries', () => {
  const start = 'начало '.repeat(80).trimEnd();
  const end = `${'конец '.repeat(119)}финал! 🦊`;
  const event = {role: 'assistant' as const, n: undefined, text: `${start} ${end}`};

  assert.equal(formatEvent(event, false).text, event.text);

  assert.equal(
    formatEvent({...event, text: `${start} middle ${end}`}, false).text,
    `${start} … ${end}`,
  );
});

test('retains both ends of a long answer', () => {
  const line = formatEvent(
    {role: 'assistant', n: 1, text: `Start ${'word '.repeat(500)}End`},
    false,
  );

  assert.match(line.text, /Start .* … .*End \(#1\)/u);
});

test('describes nested operations with their message links', () => {
  const tool = formatEvent(
    {
      role: 'tool',
      n: 2,
      name: 'edit',
      command: '',
      args: {paths: ['a', 'b']},
      failed: true,
      result: 3,
      nested: [
        {name: 'query', command: '', args: {query: 'hello'}},
        {name: 'other', command: '', args: {}},
      ],
    },
    false,
  );

  assert.match(tool.text, /"a" \+1: query "hello", other .*error \(#3\)/u);
});

test('marks failed shell commands', () => {
  const bash = formatEvent(
    {role: 'bash', n: undefined, command: 'test', failed: true, output: ''},
    false,
  );

  assert.equal(bash.text, '$ test → error');
});

test('groups consecutive lines by role', () => {
  const line = formatEvent(
    {role: 'assistant', n: 1, text: `Start ${'word '.repeat(500)}End`},
    false,
  );

  const tool = formatEvent(
    {
      role: 'tool',
      n: 2,
      name: 'edit',
      command: '',
      args: {paths: ['a', 'b']},
      failed: true,
      result: 3,
      nested: [
        {name: 'query', command: '', args: {query: 'hello'}},
        {name: 'other', command: '', args: {}},
      ],
    },
    false,
  );

  const bash = formatEvent(
    {role: 'bash', n: undefined, command: 'test', failed: true, output: ''},
    false,
  );

  const text = transcript([line, tool, bash]);

  assert.equal(text.split('[assistant]').length, 2);
});

test('caps long user messages', () => {
  const long = formatEvent({role: 'user', text: 'z'.repeat(3000), n: undefined}, false);

  assert.equal(long.text.length, 2400);
});
