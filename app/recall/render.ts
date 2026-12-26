import type {ToolDefinition} from '@earendil-works/pi-coding-agent';
import {Text, stripTerminalSequences, truncateToWidth} from '@earendil-works/pi-tui';

import type {parameters, Status} from './tool.ts';

type Definition = ToolDefinition<typeof parameters, Status>;

const plain = (text: unknown): string =>
  stripTerminalSequences(String(text)).replaceAll(
    /(?!\n)[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu,
    ' ',
  );

export const renderCall: NonNullable<Definition['renderCall']> = (args, theme, context) => {
  const refs = args?.range ?? args?.expand;
  const query = String(args?.query ?? '');
  const titleQuery = query.startsWith('#') ? query : JSON.stringify(query);

  const label = Array.isArray(refs)
    ? refs.map(n => `#${n}`).join(args.range ? '–' : ', ')
    : titleQuery;

  const text = plain(label).replaceAll('\n', ' ');
  const title = theme.fg('toolTitle', theme.bold('recall'));

  const prompt = context.expanded ? text : stripTerminalSequences(truncateToWidth(text, 100, '…'));
  return new Text(`${title} ${theme.fg('accent', prompt)}`, 0, 0);
};

export const renderResult: NonNullable<Definition['renderResult']> = (
  result,
  {expanded, isPartial},
  theme,
  context,
) => {
  if (isPartial) {
    return new Text(theme.fg('muted', '…'), 0, 0);
  }

  if (!expanded && result.details?.status) {
    return new Text(theme.fg('muted', plain(result.details.status)), 0, 0);
  }

  const text = result.content.map(part => plain(part.type === 'text' ? part.text : '')).join('\n');
  return new Text(theme.fg(context.isError ? 'error' : 'toolOutput', text), 0, 0);
};
