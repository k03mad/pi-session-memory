import {stripVTControlCharacters} from 'node:util';

import type {ToolCall, NestedToolCallRecord} from '@earendil-works/pi-ai';
import type {ExtensionContext, SessionProjection} from '@earendil-works/pi-coding-agent';

import type {Rules} from './config.ts';

export type Manager = ExtensionContext['sessionManager'];
export type Message = SessionProjection['messages'][number];

export interface Row {
  n: number;
  role: string;
  message: Message;
}

export interface Projected {
  id: string;
  n: number | undefined;
  message: Message;
  size: number;
}

export interface Call {
  name: string;
  args: Record<string, unknown>;
  failed?: boolean;
  command: string;
}

interface ToolEvent extends Call {
  role: 'tool';
  n: number | undefined;
  output?: string;
  result?: number | undefined;
  nested?: Call[];
}
type TextRole = 'user' | 'assistant' | 'branch' | `extension:${string}`;

export type Event =
  | ToolEvent
  | {role: TextRole; text: string; n: number | undefined}
  | {role: 'bash'; command: string; output: string; failed: boolean; n: number | undefined};

export const clean = (text: string): string =>
  stripVTControlCharacters(text).replaceAll(/(?![\t\n])\p{Cc}/gu, '');

export const oneLine = (text: string): string => clean(text).replaceAll(/\s+/gu, ' ').trim();

export const clip = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/u, '')}…`;

export const paths = (args: Record<string, unknown>): string[] =>
  (Array.isArray(args['paths']) ? args['paths'] : [args['path'] ?? args['file_path']]).filter(
    (p): p is string => typeof p === 'string' && p.length > 0,
  );

export const textOf = (m: Message): string => {
  if (!('content' in m)) {
    return '';
  }

  if (typeof m.content === 'string') {
    return m.content;
  }

  return m.content
    .filter(p => p.type === 'text')
    .map(p => p.text)
    .join('\n');
};

export const callsOf = (m: Message): (ToolCall | NestedToolCallRecord)[] => {
  if (m.role === 'assistant') {
    return m.content.filter(p => p.type === 'toolCall');
  }

  return m.role === 'toolResult' ? (m.nestedCalls?.calls ?? []) : [];
};

export const numbers = (manager: Manager): Map<string, number> => {
  const refs = new Map<string, number>();

  for (const e of manager.getEntries()) {
    if (e.type === 'custom_message' || (e.type === 'message' && e.message.role !== 'system')) {
      refs.set(e.id, refs.size + 1);
    }
  }

  return refs;
};

// Number before filtering: abandoned branches leave gaps, not renumbered references.
export const history = (manager: Manager, earlier = false): Row[] => {
  const refs = numbers(manager);
  const rows: Row[] = [];
  const branch = manager.getBranch();
  const last = branch.at(-1);
  let end = branch.length;

  if (
    earlier &&
    last?.type === 'message' &&
    last.message.role === 'assistant' &&
    callsOf(last.message).some(c => c.name === 'recall')
  ) {
    const start = branch.findLastIndex(
      e => e.type === 'compaction' || (e.type === 'message' && e.message.role === 'user'),
    );

    if (start !== -1 && branch[start]?.type !== 'compaction') {
      end = start;
    }
  }

  for (const e of branch.slice(0, end)) {
    const n = refs.get(e.id);

    if (!n || (e.type !== 'message' && e.type !== 'custom_message')) {
      continue;
    }

    const message: Message =
      e.type === 'custom_message'
        ? {...e, role: 'custom', timestamp: Date.parse(e.timestamp)}
        : e.message;

    if (message.role === 'bashExecution' && message.excludeFromContext) {
      continue;
    }

    const role = message.role === 'custom' ? `extension:${message.customType}` : message.role;
    rows.push({n, role, message});
  }

  return rows;
};

export const displayText = (m: Message, limit = Infinity): string => {
  if (m.role === 'bashExecution') {
    return `$ ${m.command}\n${m.output}`;
  }

  if (!('content' in m)) {
    return '';
  }

  const parts: string[] = [];

  if (m.role === 'toolResult') {
    parts.push(`${m.toolName}${m.isError ? ' (error)' : ''}`);
  }

  if (typeof m.content === 'string') {
    parts.push(m.content);
  } else {
    for (const part of m.content) {
      if (part.type === 'text') {
        parts.push(part.text);
      }

      if (part.type === 'image') {
        parts.push(`[image: ${part.mimeType}]`);
      }

      if (part.type === 'toolCall') {
        parts.push(`${part.name} ${clip(JSON.stringify(part.arguments), limit)}`);
      }
    }
  }

  if (m.role === 'toolResult') {
    for (const call of m.nestedCalls?.calls ?? []) {
      parts.push(
        `${call.name} [${call.status}] ${clip(JSON.stringify(call.arguments ?? {}), limit)}`,
      );
    }
  }

  return parts.join('\n');
};

export const eventsOf = (rows: Projected[], rules: Rules): Event[] => {
  const events: Event[] = [];
  const open = new Map<string, ToolEvent>();

  const tool = (name: string, args: Record<string, unknown>): Call => {
    const {command} = args;

    return {
      name,
      args,
      command: rules.shell.has(name.toLowerCase()) && typeof command === 'string' ? command : '',
    };
  };

  for (const {n, message: m} of rows) {
    const pushText = (role: TextRole, text: string): void => {
      if (text.trim()) {
        events.push({n, role, text: clean(text.trim())});
      }
    };

    switch (m.role) {
      case 'user': {
        const text = textOf(m).replaceAll(
          /<skill name="([^"]+)"[^>]*>[\s\S]*?<\/skill>/gu,
          '[skill: $1]',
        );

        pushText(
          'user',
          text ||
            (Array.isArray(m.content) && m.content.some(p => p.type === 'image') ? '[image]' : ''),
        );

        break;
      }

      case 'custom': {
        const summary =
          m.details && typeof m.details === 'object' && 'summary' in m.details
            ? m.details.summary
            : undefined;

        if (summary !== false) {
          pushText(
            `extension:${clip(oneLine(m.customType), 80)}`,
            typeof summary === 'string' ? summary : textOf(m),
          );
        }

        break;
      }

      case 'branchSummary': {
        pushText('branch', m.summary);
        break;
      }

      case 'bashExecution': {
        if (!m.excludeFromContext) {
          events.push({
            n,
            role: 'bash',
            command: m.command,
            output: m.output,
            failed: m.cancelled || m.exitCode !== 0,
          });
        }

        break;
      }

      case 'assistant': {
        open.clear();

        for (const part of m.content) {
          if (part.type === 'text') {
            pushText('assistant', part.text);
          }

          if (part.type !== 'toolCall' || !part.name) {
            continue;
          }

          const call: ToolEvent = {n, role: 'tool', ...tool(part.name, part.arguments)};
          open.set(part.id, call);
          events.push(call);
        }

        break;
      }

      case 'toolResult': {
        const call = open.get(m.toolCallId);

        if (!call) {
          break;
        }

        open.delete(m.toolCallId);
        call.result = n;
        call.failed = m.isError;

        if (call.command) {
          call.output = textOf(m);
        }

        call.nested = (m.nestedCalls?.calls ?? []).map(c => ({
          ...tool(c.name, c.arguments ?? {}),
          failed: c.status !== 'ok',
        }));

        break;
      }

      default: {
        break;
      }
    }
  }

  return events;
};
