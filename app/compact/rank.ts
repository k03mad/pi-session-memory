import type {FileOperations} from '@earendil-works/pi-coding-agent';

import type {Rules} from '../lib/config.ts';
import {commandLines} from '../lib/extract.ts';
import {type Call, type Event, paths} from '../lib/session.ts';

import {formatEvent, type Line, transcript} from './transcript.ts';

const trivial =
  /^(?:set\s+[-+]|cd(?:\s+\S+)?$|export\s+\w+=|pwd$|true$|:$|ls(?:\s|$)|echo\b|clear$|sleep\b)/;

const MAX_EVENTS = 120;
const RECENT = 16;

interface Ranked {
  event: Event;
  index: number;
  score: number;
  important: boolean;
  closing: boolean;
  key: string;
}

const points = (event: Event | Call, files: FileOperations, rules: Rules): number => {
  if (!('command' in event)) {
    if (event.role === 'user') {
      return 26;
    }

    return event.role === 'assistant' ? 10 : 12;
  }

  const {command} = event;
  const direct = !('name' in event);
  const name = direct ? '' : event.name.toLowerCase();
  let score = 12;

  if (direct) {
    score = 8;
  } else if (rules.edit.has(name)) {
    score = 34;
  } else if (rules.read.has(name)) {
    score = 6;
  }

  if (rules.build.test(command)) {
    score += direct ? 22 : 14;
  }

  if (event.failed) {
    score += 24;
  }

  if (rules.workflow.test(command)) {
    score += 14;
  }

  if (command && !event.failed && commandLines(command).every(s => trivial.test(s))) {
    score -= 16;
  }

  const names = direct ? [] : paths(event.args);

  if (names.some(p => files.written.has(p) || files.edited.has(p))) {
    score += 18;
  }

  if (names.some(p => files.read.has(p))) {
    score += 6;
  }

  return score;
};

const keyOf = (event: Event, rules: Rules): string => {
  if (!('command' in event)) {
    return '';
  }

  const tool = event.role === 'bash' ? event.role : event.name;
  let subject = event.command || (event.role === 'tool' ? paths(event.args).join('\n') : '');

  for (const [index, pattern] of rules.groupById.entries()) {
    const id = event.command.match(pattern)?.[1];

    if (id) {
      subject = `group:${index}:${id}`;
      break;
    }
  }

  return subject && `${tool}:${Boolean(event.failed)}:${subject}`;
};

const rank = (events: Event[], files: FileOperations, rules: Rules): Ranked[] => {
  const items = events.map((event, index) => {
    const next = events[index + 1];

    const closing =
      event.role === 'assistant' && event.text.length >= 120 && (!next || next.role === 'user');

    const calls = [event, ...(event.role === 'tool' ? (event.nested ?? []) : [])];
    const base = Math.max(...calls.map(call => points(call, files, rules)));
    const score = base + Math.round((12 * index) / Math.max(1, events.length - 1));

    const important =
      score >= 34 ||
      calls.some(
        call =>
          'command' in call &&
          (call.failed ||
            ('name' in call && rules.edit.has(call.name.toLowerCase())) ||
            rules.build.test(call.command)),
      );

    return {
      event,
      index,
      score: score + (closing ? 14 : 0),
      important,
      closing,
      key: keyOf(event, rules),
    };
  });

  for (const {index, important} of items) {
    if (!important) {
      continue;
    }

    const prev = items.slice(Math.max(0, index - 8), index);
    const user = prev.findLast(x => x.event.role === 'user');
    const assistant = prev.slice(-4).findLast(x => x.event.role === 'assistant');

    const next = items
      .slice(index + 1, index + 5)
      .find(x => ['assistant', 'bash'].includes(x.event.role));

    if (user) {
      user.score += 10;
    }

    if (assistant) {
      assistant.score += 7;
    }

    if (next) {
      next.score += 5;
    }
  }

  return items;
};

export const select = (
  events: Event[],
  files: FileOperations,
  budget: number,
  previous: Line[],
  rules: Rules,
): Line[] => {
  const items = rank(events, files, rules);
  const selected: {index: number; line: Line}[] = [];
  const seen = new Set<string>();
  let remaining = budget;

  const take = (item: Ranked): void => {
    const line = formatEvent(item.event, item.closing);
    const cost = line.text.length + line.role.length + 5;

    if (cost > remaining) {
      return;
    }

    selected.push({index: item.index, line});
    remaining -= cost;

    if (item.key) {
      seen.add(item.key);
    }
  };

  for (const item of items.splice(-RECENT).toReversed()) {
    take(item);
  }

  items.sort((a, b) => b.score - a.score || b.index - a.index);

  for (const item of items) {
    if (selected.length >= MAX_EVENTS || remaining < 8) {
      break;
    }

    if (!seen.has(item.key)) {
      take(item);
    }
  }

  const lines = selected.toSorted((a, b) => a.index - b.index).map(s => s.line);
  remaining = budget - transcript(lines).length;

  for (let i = previous.length - 1; i >= 0 && lines.length < MAX_EVENTS; i--) {
    const line = previous[i];

    if (!line) {
      break;
    }

    const cost = line.text.length + (line.role === lines[0]?.role ? 1 : line.role.length + 5);

    if (cost > remaining) {
      break;
    }

    lines.unshift(line);
    remaining -= cost;
  }

  return lines;
};
