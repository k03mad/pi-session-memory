import {Script} from 'node:vm';

import {type Row, callsOf, clip, textOf} from './session.ts';

const MAX_HITS = 50;
const SEARCH_MS = 3000;
const K = 1.2;
const B = 0.75;

interface Hit {
  i: number;
  at: number;
}
interface Ranked extends Hit {
  length: number;
  matches: {j: number; tf: number}[];
  score: number;
}

const omitEncoded = (run: string): string => {
  const count = (pattern: RegExp): number => run.matchAll(pattern).reduce(n => n + 1, 0);

  return count(/[0-9]/g) >= run.length * 0.05 &&
    count(/[A-Z]/g) >= run.length * 0.15 &&
    count(/[a-z]/g) >= run.length * 0.15
    ? '…'
    : run;
};

const argumentsOf = (m: Row['message']): string => {
  let args = '';

  for (const call of callsOf(m)) {
    if (call.name === 'recall') {
      continue;
    }

    for (const value of Object.values(call.arguments ?? {}).flat()) {
      const parts = value && typeof value === 'object' ? Object.values(value) : [value];

      for (const part of parts) {
        if (typeof part === 'string') {
          args += `\n${part.slice(0, 2000 - args.length)}`;
        }

        if (args.length >= 2000) {
          return args.slice(0, 2000);
        }
      }
    }
  }

  return args;
};

const searchable = ({role, message: m}: Row): string => {
  if (m.role === 'toolResult' && m.toolName === 'recall') {
    return '';
  }

  const body = m.role === 'bashExecution' ? `${m.command} ${m.output}` : textOf(m);
  const args = argumentsOf(m);

  if (!body && !args) {
    return '';
  }

  const text = `${role} ${body}${args}`;
  return text.replaceAll(/[A-Za-z0-9+/=]{1000,}/g, omitEncoded);
};

// A between-message deadline alone cannot interrupt one slow RegExp. Only data enters the fixed script.
const matchPositions = new Script(`
  const regex = new RegExp(pattern, 'gi');
  const matches = [];
  for (let i = 0; i < docs.length; i++) {
    if (!docs[i]) continue;
    const hits = docs[i].matchAll(regex);
    const first = hits.next().value;
    if (!first) continue;
    const tf = count ? hits.reduce(n => n + 1, 1) : 1;
    matches.push({ i, at: first.index, tf });
  }
  matches;
`);

const regexHits = (
  docs: string[],
  pattern: string,
  deadline: number,
  count = false,
): (Hit & {tf: number})[] => {
  if (!/[|*+?{}()[\]\\^$.]/.test(pattern)) {
    return [];
  }

  const simplified = pattern.replaceAll(/\\.|\[[^\]]*\]/g, '_');

  if (/\([^)]*(?:[+*]|\{\d+,\})[^)]*\)(?:[+*]|\{\d+,\})/.test(simplified)) {
    return [];
  }

  try {
    return matchPositions.runInNewContext(
      {docs, pattern, count},
      {timeout: Math.max(1, deadline - Date.now())},
    );
  } catch (err) {
    const error = err as {name: string; code?: string};

    if (error.name === 'SyntaxError') {
      return [];
    }

    if (error.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') {
      throw new Error('Search exceeded 3s. Simplify the regex.', {cause: err});
    }

    throw error;
  }
};

const literalHit = (text: string, term: string): {at: number; tf: number} | undefined => {
  if (!term) {
    return;
  }

  const at = text.indexOf(term);

  if (at === -1) {
    return;
  }

  let tf = 0;

  for (let pos = at; pos >= 0; pos = text.indexOf(term, pos + term.length)) {
    tf++;
  }

  return {at, tf};
};

const keywords = (docs: string[], query: string, check: () => void, deadline: number): Ranked[] => {
  const terms = [...new Set(query.split(/\s+/))];

  const patterns = terms.map(term => {
    check();
    const matches = regexHits(docs, term, deadline, true);
    return matches.length > 0 ? new Map(matches.map(hit => [hit.i, hit])) : undefined;
  });

  const frequency = terms.map(() => 0);
  const hits: Ranked[] = [];
  let words = 0;

  for (const [i, doc] of docs.entries()) {
    check();
    const text = doc.toLowerCase();
    const length = (text.match(/\s+/g)?.length ?? 0) + 1;
    words += length;
    const matches = [];
    let at = Infinity;

    for (const [j, raw] of terms.entries()) {
      const hit = patterns[j] ? patterns[j].get(i) : literalHit(text, raw.toLowerCase());

      if (!hit) {
        continue;
      }

      at = Math.min(at, hit.at);
      frequency[j] = (frequency[j] ?? 0) + 1;
      matches.push({j, tf: hit.tf});
    }

    if (matches.length > 0) {
      hits.push({i, at, matches, length, score: 0});
    }
  }

  const avg = words / docs.length;
  const idf = frequency.map(df => Math.log(1 + (docs.length - df + 0.5) / (df + 0.5)));

  for (const hit of hits) {
    const norm = K * (1 - B + (B * hit.length) / avg);

    hit.score = hit.matches.reduce(
      (total, {j, tf}) => total + ((idf[j] ?? 0) * tf * (K + 1)) / (tf + norm),
      0,
    );
  }

  hits.sort((a, b) => b.score - a.score);
  const distinct = new Set(terms.map(term => term.toLowerCase()));
  return distinct.size > 1 ? hits.filter(h => h.score >= (hits[0]?.score ?? 0) * 0.2) : hits;
};

const snippet = (text: string, offset: number): string => {
  let at = offset;
  const lines = text.split('\n');
  let i = 0;

  while (i + 1 < lines.length && at > (lines[i]?.length ?? 0)) {
    at -= (lines[i++]?.length ?? 0) + 1;
  }

  const start = Math.max(0, i - 2);

  return lines
    .slice(start, i + 3)
    .map((line, j) => {
      const pos = start + j === i ? Math.max(0, Math.min(at - 150, line.length - 300)) : 0;

      return (
        (pos ? '…' : '') + clip(line.slice(pos).replace(/^[\uDC00-\uDFFF]/, ''), pos ? 299 : 300)
      );
    })
    .join('\n');
};

export const search = (
  rows: Row[],
  query: string,
  signal?: AbortSignal,
): {total: number; results: {n: number; role: string; text: string}[]} => {
  const deadline = Date.now() + SEARCH_MS;

  const check = (): void => {
    signal?.throwIfAborted();

    if (Date.now() > deadline) {
      throw new Error('Search exceeded 3s. Use a more specific query.');
    }
  };

  const docs = rows.map(row => {
    check();
    return searchable(row);
  });

  check();
  let hits: Hit[] = regexHits(docs, query, deadline);

  if (hits.length === 0) {
    hits = keywords(docs, query, check, deadline);
  }

  const results = hits.slice(0, MAX_HITS).map(({i, at}) => {
    check();
    const row = rows[i];

    if (!row) {
      throw new Error('Invalid search result');
    }

    const offset = row.role.length + 1;

    return {
      n: row.n,
      role: row.role,
      text: snippet((docs[i] ?? '').slice(offset), Math.max(0, at - offset)),
    };
  });

  return {results, total: hits.length};
};
