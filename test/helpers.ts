import type {FileOperations} from '@earendil-works/pi-coding-agent';

import type {Manager, Projected, Message} from '../app/lib/session.ts';

export const files: FileOperations = {
  read: new Set(['a']),
  written: new Set(['b']),
  edited: new Set(['c']),
};

export const user = (content: unknown): object => ({role: 'user', content});

export const call = (name: string, args?: object): object => ({
  type: 'toolCall',
  id: name,
  name,
  arguments: args,
});

export const assistant = (...content: object[]): object => ({role: 'assistant', content});

export const result = (name: string, text: string, extra: object = {}): object => ({
  role: 'toolResult',
  toolCallId: name,
  toolName: name,
  content: [{type: 'text', text}],
  ...extra,
});

export const project = (...messages: object[]): Projected[] =>
  messages.map((m, i) => ({n: i + 1, id: String(i + 1), message: m as Message, size: 100}));

export const manager = (...messages: object[]): Manager => {
  const entries = project(...messages).map(({id, message}) => ({id, type: 'message', message}));

  return {
    getEntries: () => entries,
    getBranch: () => entries,
    buildSessionProjection: () => ({
      messages,
      entries: entries.map(sourceEntry => ({sourceEntry, messages: [sourceEntry.message]})),
    }),
  } as unknown as Manager;
};
