import type {FileOperations} from '@earendil-works/pi-coding-agent';

import type {Rules} from '../lib/config.ts';
import {extract} from '../lib/extract.ts';
import {type Projected, eventsOf} from '../lib/session.ts';

import {select} from './rank.ts';
import {type Details, type Previous, type Span, savedLines, transcript} from './transcript.ts';

const note =
  'Use `recall` to recover prior work, decisions, and context. References (#N) point to original messages accessible via recall. Do not redo work already completed.';

const section = (name: string, rows: string[]): string =>
  rows.length > 0 ? `[${name}]\n- ${rows.join('\n- ')}` : '';

export const summarize = (
  rows: Projected[],
  fileOps: FileOperations,
  budget: number,
  rules: Rules,
  previous?: Previous,
): {summary: string; details: Omit<Details, 'stats'>} | undefined => {
  const events = eventsOf(rows, rules);

  if (events.length === 0) {
    return;
  }

  const {files, commits, users} = extract(events, rules, previous?.details);
  const lines = select(events, fileOps, budget, savedLines(previous), rules);

  const header = [
    section(
      'Files And Changes',
      Object.entries(files)
        .filter(([, list]) => list.length)
        .map(([kind, list]) => `${kind}: ${list.join(', ')}`),
    ),
    section(
      'Commits',
      commits.map(({hash, subject}) => (hash ? `${hash}: ${subject}` : subject)),
    ),
    section(
      'User Messages',
      users.map(({text, n}) => `${text} (#${n})`),
    ),
  ]
    .filter(Boolean)
    .join('\n\n');

  if (!header && lines.length === 0) {
    return;
  }

  const spans: Span[] = [];
  const separator = '\n\n---\n\n';
  const prefix = header && lines.length > 0 ? header + separator : header;
  const summary = transcript(lines, prefix, spans) + separator + note;
  return {summary, details: {compactor: 'session-memory' as const, files, commits, users, spans}};
};
