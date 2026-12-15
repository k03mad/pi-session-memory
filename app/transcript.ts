import type {CompactionEntry} from '@earendil-works/pi-coding-agent';

import {type Records, commandLines, segmenter, wordsOf} from './extract.ts';
import {type Call, type Event, clip, oneLine, paths} from './session.ts';

export interface Line {
  role: string;
  text: string;
}

export type Span = [string, number, number];

export interface Details extends Records {
  compactor: 'tool-recall';
  spans: Span[];
  stats: {ratio: number; kept: number; total: number};
}

export type Previous = CompactionEntry<Details>;

const shorten = (text: string, head: number, tail: number): string => {
  const parts = wordsOf(text)
    .take(head + tail + 1)
    .toArray();

  if (parts.length <= head + tail) {
    return text;
  }

  const segments = segmenter.segment(text);
  let pos = text.length;

  let remaining = tail;

  while (remaining && pos > 0) {
    const word = segments.containing(pos - 1);

    if (!word) {
      break;
    }

    pos = word.index;

    if (word.isWordLike) {
      remaining--;
    }
  }

  return `${text.slice(0, parts[head]?.index).trimEnd()} … ${text.slice(pos)}`;
};

const label = (call: Call): string => {
  const files = paths(call.args);
  let value: unknown = files[0];

  if (call.command) {
    value = commandLines(call.command).join('; ');
  }

  value ??= call.args['query'] ?? call.args['code'] ?? call.args['name'];

  return (
    call.name +
    (value ? ` ${JSON.stringify(clip(oneLine(String(value)), 180))}` : '') +
    (files.length > 1 ? ` +${files.length - 1}` : '')
  );
};

export const formatEvent = (event: Event, closing: boolean): Line => {
  const ref = event.n ? ` (#${event.n})` : '';

  if (event.role === 'tool') {
    let text = `* ${label(event)}`;

    if (event.nested?.length) {
      text += `: ${clip(event.nested.map(label).join(', '), 360)}`;
    }

    text += event.failed ? `${ref} → error (#${event.result})` : ref;

    return {role: 'assistant', text};
  }

  let role: string = event.role;
  let text: string;

  if (event.role === 'bash') {
    text = `$ ${clip(
      oneLine(commandLines(event.command).join('; ')),
      200,
    )}${event.failed ? ' → error' : ''}`;

    role = 'user';
  } else {
    const plain = event.text.replaceAll(/\s+/g, ' ');

    if (role === 'user') {
      text = shorten(plain, 128, 128);
    } else if (role === 'assistant') {
      text = shorten(plain, closing ? 120 : 80, 120);
    } else {
      text = clip(plain, 600);
    }

    if (text.length > 2400) {
      text = `${clip(text, 1200)} ${text.slice(-1199).replace(/^[\uDC00-\uDFFF]/, '')}`;
    }
  }

  return {role, text: text + ref};
};

export const transcript = (events: Line[], prefix = '', spans?: Span[]): string => {
  let previous;
  let result = prefix;

  for (const {role, text} of events) {
    result += role === previous ? '\n' : `${previous ? '\n\n' : ''}[${role}]\n`;
    spans?.push([role, result.length, text.length]);
    result += text;
    previous = role;
  }

  return result;
};

// Reference whole events in the stored summary instead of persisting the transcript twice.
export const savedLines = (entry?: Previous): Line[] =>
  entry?.details?.spans.map(([role, start, length]) => ({
    role,
    text: entry.summary.slice(start, start + length),
  })) ?? [];
