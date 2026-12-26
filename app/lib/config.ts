import {readFile} from 'node:fs/promises';
import path from 'node:path';

import {getAgentDir} from '@earendil-works/pi-coding-agent';

export interface Rules {
  shell: Set<string>;
  read: Set<string>;
  edit: Set<string>;
  commit: RegExp;
  build: RegExp;
  workflow: RegExp;
  groupById: RegExp[];
}

const record = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Expected an object');
  }

  return value as Record<string, unknown>;
};

const list = (config: Record<string, unknown>, key: string): string[] => {
  const values = config[key];

  if (values === undefined) {
    return [];
  }

  if (!Array.isArray(values) || !values.every(value => typeof value === 'string' && value.trim())) {
    throw new TypeError(`Expected an array of names for ${key}`);
  }

  return values.map((value: string) => value.trim().toLowerCase());
};

// Treat command names as literal words, never as user-supplied regular expressions.
const phrase = (name: string): string =>
  name
    .split(/\s+/u)
    .map(word => RegExp.escape(word))
    .join(String.raw`\s+`);

const match = (patterns: string[]): RegExp => new RegExp(`\\b(?:${patterns.join('|')})\\b`, 'iu');

export const rulesFor = (settings: unknown = {}): Rules => {
  const config = record(settings);
  const vcs = ['git', ...list(config, 'vcs')].map(name => phrase(name)).join('|');
  const builds = list(config, 'buildCommands').map(name => phrase(name));
  const workflows = list(config, 'workflowCommands').map(name => phrase(name));
  const actions = 'commit|push|merge|rebase|revert|cherry-pick|tag|reset|checkout|branch';

  return {
    shell: new Set(['bash', 'powershell', ...list(config, 'shellTools')]),
    read: new Set(['read', 'grep', 'ls', 'find', 'glob', ...list(config, 'readTools')]),
    edit: new Set(['edit', 'write', ...list(config, 'editTools')]),
    commit: new RegExp(`^(?:${vcs})\\s+commit\\b`, 'u'),
    build: match([
      String.raw`(?:bun|npm|pnpm|yarn|node|pytest|cargo|go|mvn|gradle)\b[^\n]*(?:test|spec|check|lint|build|tsc)\w*`,
      'pytest',
      ...builds,
    ]),
    workflow: match([`(?:${vcs})\\s+(?:${actions})`, String.raw`gh\s+(?:pr|issue)`, ...workflows]),
    groupById: [
      /\bgh\s+pr\s+(?:view|checks)\s+(\d+)\b/u,
      ...list(config, 'groupById').map(
        name => new RegExp(`\\b${phrase(name)}(?:=|\\s+)(\\d+)\\b`, 'u'),
      ),
    ],
  };
};

export const loadRules = async (): Promise<Rules | undefined> => {
  try {
    const text = await readFile(path.join(getAgentDir(), 'ext-config.json'), 'utf8');
    return rulesFor(record(JSON.parse(text))['session-memory']);
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') {
      return rulesFor();
    }

    // A JSON parse error may contain fragments of unrelated settings.
    return undefined;
  }
};
