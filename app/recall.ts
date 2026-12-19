import {type AgentToolResult, DEFAULT_MAX_BYTES} from '@earendil-works/pi-coding-agent';
import {Type, type Static} from 'typebox';

import {search} from './search.ts';
import {
  type Manager,
  type Row,
  type Message,
  callsOf,
  clip,
  displayText,
  history,
  paths,
} from './session.ts';

const index = Type.Integer({minimum: 1});

export const parameters = Type.Object(
  {
    query: Type.Optional(
      Type.String({
        minLength: 1,
        description: 'Keyword, regex or #N:path for file changes in message N',
      }),
    ),
    range: Type.Optional(
      Type.Array(index, {
        minItems: 2,
        maxItems: 2,
        description: 'Preview messages [from, to] inclusive',
      }),
    ),
    expand: Type.Optional(Type.Array(index, {minItems: 1, description: 'Full messages by number'})),
    page: Type.Optional(index),
  },
  {additionalProperties: false},
);

export type Args = Static<typeof parameters>;

export interface Status {
  status: string;
}

interface Page {
  body: string;
  pages: number;
}

const toIndex = (value: unknown): unknown =>
  typeof value === 'string' && /^#?\d+$/.test(value.trim())
    ? Number(value.trim().replace('#', ''))
    : value;

export const prepareArguments = (input: unknown): Args => {
  const raw = input as Record<string, unknown> | undefined;
  const args: Record<string, unknown> = {};

  for (const key of ['query', 'range', 'expand', 'page']) {
    const value = raw?.[key];

    if (value !== undefined && value !== null) {
      args[key] = key === 'page' ? toIndex(value) : value;
    }
  }

  for (const key of ['range', 'expand']) {
    let value = args[key];

    if (value === undefined) {
      continue;
    }

    if (typeof value === 'string') {
      let text = value.trim().replaceAll(/^\[|\]$/g, '');

      if (key === 'range') {
        text = text.replace(/^(#?\d+)\s*(?:-|\.\.|to)\s*(#?\d+)$/i, '$1,$2');
      }

      value = text.split(/[,\s]+/);
    }

    const list = (Array.isArray(value) ? value : [value]).map(item => toIndex(item));

    if (key === 'range') {
      if (list.length === 1) {
        list.push(list[0]);
      }

      if (Number(list[1]) < Number(list[0])) {
        list.reverse();
      }
    }

    args[key] = list;
  }

  return args as Args;
};

const normalizePath = (path: string): string => path.replaceAll('\\', '/');

const fileOperation = (message: Message, path: string): string => {
  const needle = normalizePath(path);
  const files = new Map<string, string[]>();

  for (const {name, arguments: args} of callsOf(message)) {
    if (!args) {
      continue;
    }

    let text: unknown = args['content'];

    if (typeof text !== 'string') {
      const edits = (Array.isArray(args['edits']) ? args['edits'] : [args]) as {
        oldText?: string;
        newText?: string;
      }[];

      text = edits
        .filter(e => e && (typeof e.oldText === 'string' || typeof e.newText === 'string'))
        .map(e => `Before:\n${e.oldText ?? ''}\nAfter:\n${e.newText ?? ''}`)
        .join('\n\n');

      if (!text) {
        continue;
      }
    }

    for (const file of paths(args)) {
      if (!normalizePath(file).includes(needle)) {
        continue;
      }

      if (!files.has(file)) {
        files.set(file, []);
      }

      files.get(file)?.push(`Tool: ${name}\n${text}`);
    }
  }

  const names = [...files.keys()];

  if (names.length === 0) {
    throw new Error('No matching file operation in this message.');
  }

  const file =
    names.find(p => normalizePath(p) === needle) ?? (names.length === 1 ? names[0] : undefined);

  if (!file) {
    throw new Error(`Ambiguous path. Specify one of: ${clip(names.join(', '), 1000)}`);
  }

  return `File: ${file}\n${files.get(file)?.join('\n\n')}`;
};

// Reserve space for counts, navigation and hints, including on continuation pages.
const BODY_BYTES = DEFAULT_MAX_BYTES - 512;

const textPage = (text: string, page: number): Page => {
  const bytes = Buffer.from(text);
  let start = 0;
  let pages = 0;
  let body = '';

  do {
    let end = Math.min(start + BODY_BYTES, bytes.length);

    if (end < bytes.length) {
      const newline = bytes.subarray(start, end).lastIndexOf(10);
      end = newline === -1 ? end : start + newline + 1;

      // Do not split UTF-8 continuation bytes across pages.
      while (bytes.readUInt8(end) >= 128 && bytes.readUInt8(end) < 192) {
        end--;
      }
    }

    if (++pages === page) {
      body = bytes.toString('utf8', start, end);
    }

    start = end;
  } while (start < bytes.length);

  return {body, pages};
};

const header = (row: Pick<Row, 'n' | 'role'>): string => `#${row.n} [${clip(row.role, 80)}] `;

const count = (n: number, label: string, plural = `${label}s`): string =>
  `${n} ${n === 1 ? label : plural}`;

const expand = (rows: Row[], wanted: Set<number>): string => {
  const found = rows.filter(row => wanted.has(row.n));

  if (found.length !== wanted.size) {
    throw new Error('Message not found on the active branch.');
  }

  const output = [];
  let ids = new Set<string>();

  for (const row of rows) {
    const m = row.message;

    if (m.role === 'assistant') {
      ids = new Set(wanted.has(row.n) ? callsOf(m).map(c => c.id) : []);
    }

    if (wanted.has(row.n)) {
      output.push(header(row) + displayText(m));
    } else if (m.role === 'toolResult' && ids.delete(m.toolCallId)) {
      const text = displayText(m);

      output.push(
        header(row) +
          clip(text, 4000) +
          (text.length > 4000 ? ` [expand:[${row.n}] for full result]` : ''),
      );
    }
  }

  return output.join('\n\n');
};

const pageOf = <T>(items: T[], size: number, page: number, render: (value: T) => string): Page => {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const slice = items.slice((page - 1) * size, page * size);
  return {pages, body: slice.map(item => render(item)).join('\n\n')};
};

export const recall = (
  args: Args,
  manager: Manager,
  signal?: AbortSignal,
): AgentToolResult<Status> => {
  signal?.throwIfAborted();
  const {range, expand: indices, page = 1} = args;
  const query = args.query?.trim();

  if ([range, indices, query].filter(Boolean).length !== 1) {
    throw new Error('Use exactly one of query, range or expand.');
  }

  const file = query?.match(/^#(\d+):(.+)$/);
  const rows = history(manager, Boolean(query && !file));

  let hint = '',
    label,
    result;

  if (file) {
    const row = rows.find(item => item.n === Number(file[1]));

    if (!row) {
      throw new Error('Message not found on the active branch.');
    }

    const text = fileOperation(row.message, file[2] ?? '');
    label = count(text.split('\n').length, 'line');
    result = textPage(text, page);
  } else if (indices) {
    const wanted = new Set(indices);
    label = count(wanted.size, 'message');
    result = textPage(expand(rows, wanted), page);
  } else if (range) {
    const items = rows.filter(row => row.n >= (range[0] ?? 0) && row.n <= (range[1] ?? 0));
    label = count(items.length, 'message');
    result = pageOf(items, 20, page, row => header(row) + clip(displayText(row.message, 300), 620));
    hint = 'Use expand:[N] for full text.';
  } else {
    const {total, results} = search(rows, query ?? '', signal);

    label =
      count(total, 'match', 'matches') +
      (total > results.length ? ` · showing ${results.length}` : '');

    result = pageOf(results, 5, page, row => header(row) + row.text);

    if (total) {
      hint = 'Use expand:[N] for full text, range:[from,to] for surrounding messages.';
    }
  }

  const {body, pages} = result;

  if (page > pages) {
    throw new Error(`Page ${page} outside 1–${pages}.`);
  }

  const status = label + (pages > 1 ? ` · page ${page}/${pages}` : '');
  const next = page < pages ? `Use page:${page + 1} to continue.` : '';
  const text = [status, body, hint, next].filter(Boolean).join('\n\n');
  return {content: [{type: 'text', text}], details: {status}};
};
