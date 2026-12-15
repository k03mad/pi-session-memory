import type {Rules} from './config.ts';
import {clip, type Event, oneLine, paths} from './session.ts';

interface Commit {
  hash: string | undefined;
  subject: string;
}

export interface Records {
  files: {Modified: string[]; Created: string[]; Read: string[]};
  commits: Commit[];
  users: {text: string; n: number}[];
}

export const segmenter = new Intl.Segmenter(undefined, {granularity: 'word'});

export const wordsOf = (text: string): IteratorObject<Intl.SegmentData> =>
  Iterator.from(segmenter.segment(text)).filter(word => word.isWordLike);

// Keep commands, not the contents of files passed on stdin.
export const commandLines = (raw: string): string[] => {
  const lines = raw.replaceAll(/\\\r?\n/gu, ' ').split(/\r?\n/u);
  const result: string[] = [];
  let end: string | undefined;

  for (const line of lines) {
    if (end) {
      if (line.trim() === end) {
        end = undefined;
      }

      continue;
    }

    if (!line.trim() || line.trimStart().startsWith('#')) {
      continue;
    }

    result.push(line.trim());
    end = line.match(/<<-?\s*['"]?([\w.-]+)['"]?\s*$/u)?.[1];
  }

  return result;
};

const commitsOf = (event: Extract<Event, {role: 'bash' | 'tool'}>, rules: Rules): Commit[] => {
  if (event.failed || event.output === undefined) {
    return [];
  }

  const commands = commandLines(event.command).flatMap(line =>
    line.split(/&&|;/u).map(part => part.trim()),
  );

  if (!commands.some(cmd => rules.commit.test(cmd))) {
    return [];
  }

  const records: Commit[] = [];

  for (const [, hash, title] of event.output.matchAll(
    /^\[[^\]\n]+ ([a-f\d]{7,64})\]\s+(.+)$/gimu,
  )) {
    if (hash && title) {
      records.push({hash: hash.slice(0, 10), subject: clip(oneLine(title), 240)});
    }
  }

  if (records.length > 0) {
    return records;
  }

  // Without a receipt, only trust the exit status of the commit itself.
  const cmd = commands.at(-1);

  if (!cmd || !rules.commit.test(cmd) || /[|&;]|--(?:dry-run|help)\b|\s-h\b/u.test(cmd)) {
    return [];
  }

  const subject = cmd.match(/\s(?:-[a-zA-Z]*m\s+|--message[= ])(?:"([^"]+)"|'([^']+)'|(\S+))/u);
  const title = subject?.slice(1).find(Boolean);

  if (!title || title.includes('$')) {
    return [];
  }

  const hash = event.output.match(/^\s*"hash":\s*"([a-f\d]{7,64})"/imu)?.[1]?.slice(0, 10);
  return [{hash, subject: clip(oneLine(title), 240)}];
};

const recent = <T>(
  list: T[],
  value: T,
  limit: number,
  key: (item: T) => unknown = x => x,
): void => {
  const index = list.findIndex(x => key(x) === key(value));

  if (index !== -1) {
    list.splice(index, 1);
  }

  list.push(value);

  if (list.length > limit) {
    list.shift();
  }
};

export const extract = (events: Event[], rules: Rules, previous?: Records): Records => {
  const files: Records['files'] = structuredClone(
    previous?.files ?? {Modified: [], Created: [], Read: []},
  );

  const commits = [...(previous?.commits ?? [])];
  const users = [...(previous?.users ?? [])];

  for (const event of events) {
    if (event.role === 'user' && event.n) {
      const text = clip(oneLine(event.text), 300);

      if (wordsOf(text).take(2).toArray().length === 2) {
        recent(users, {text, n: event.n}, 15, item => item.text);
      }
    }

    if (event.role !== 'tool' && event.role !== 'bash') {
      continue;
    }

    for (const commit of commitsOf(event, rules)) {
      recent(commits, commit, 8, item => item.hash || item.subject);
    }

    if (event.role !== 'tool') {
      continue;
    }

    for (const call of [event, ...(event.nested ?? [])]) {
      if (call.failed || (call === event && !event.result)) {
        continue;
      }

      for (const path of paths(call.args)) {
        const name = clip(oneLine(path), 350);

        if (rules.edit.has(call.name.toLowerCase())) {
          const created =
            files.Created.includes(name) ||
            (call.name === 'write' && !files.Read.includes(name) && !files.Modified.includes(name));

          recent(created ? files.Created : files.Modified, name, 10);
        } else if (rules.read.has(call.name.toLowerCase())) {
          recent(files.Read, name, 10);
        }
      }
    }
  }

  return {files, commits, users};
};
