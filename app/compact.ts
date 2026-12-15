import {getCurrentSystemMessage} from '@earendil-works/pi-ai';
import {
  type ExtensionContext,
  type SessionBeforeCompactEvent,
  type SessionBeforeCompactResult,
  type SessionCompactEvent,
  estimateTokens,
} from '@earendil-works/pi-coding-agent';

import type {Rules} from './config.ts';
import {type Projected, type Message, numbers} from './session.ts';
import {summarize} from './summary.ts';
import type {Details, Previous} from './transcript.ts';

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

const turns = (rows: Projected[]): number =>
  rows.reduce((count, row) => count + Number(row.message.role === 'user'), 0);

const chars = (message: Message): number => estimateTokens(message) * 4;
const tailSize = (rows: Projected[]): number => rows.reduce((n, row) => n + row.size, 0);
const format = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export const chooseCut = (rows: Projected[], target: number): number => {
  const results = new Set<string>();
  let size = 0;
  let anchor;
  let expanded;
  let budget;

  for (let i = rows.length - 1; i > 0; i--) {
    const row = rows[i];

    if (!row) {
      continue;
    }

    const {message, size: cost} = row;
    size += cost;

    if (message.role === 'toolResult') {
      results.add(message.toolCallId);
    }

    if (message.role === 'assistant') {
      for (const part of message.content) {
        if (part.type === 'toolCall') {
          results.delete(part.id);
        }
      }
    }

    if (results.size > 0 || message.role === 'toolResult') {
      continue;
    }

    if (size <= target) {
      budget = i;
    }

    if (message.role !== 'user') {
      continue;
    }

    anchor ??= {i, size};

    if (size <= target) {
      expanded = i;
    }

    if (size > target) {
      break;
    }
  }

  if (!anchor || anchor.size > 2.5 * target) {
    return budget ?? rows.length;
  }

  return anchor.size <= 0.2 * target ? (expanded ?? anchor.i) : anchor.i;
};

export const compact = (
  {preparation, signal}: SessionBeforeCompactEvent,
  ctx: ExtensionContext,
  rules: Rules,
): SessionBeforeCompactResult => {
  if (signal.aborted) {
    return {cancel: true};
  }

  const {tokensBefore, fileOps} = preparation;
  const window = ctx.getContextUsage()?.contextWindow ?? ctx.model?.contextWindow;

  if (!window) {
    return {cancel: true};
  }

  const target = Math.min(25_000, window * 0.1);
  const budget = clamp(window * 0.02, 1000, 5000);
  const manager = ctx.sessionManager;
  const refs = numbers(manager);
  const projection = manager.buildSessionProjection();
  const rows: Projected[] = [];
  let previous: Previous | undefined;

  for (const {sourceEntry, messages} of projection.entries) {
    if (sourceEntry.type === 'compaction') {
      if (
        messages.length > 0 &&
        (sourceEntry.details as Partial<Details> | undefined)?.compactor === 'tool-recall'
      ) {
        previous = sourceEntry as Previous;
      }

      continue;
    }

    for (const message of messages) {
      if (
        message.role === 'system' ||
        (message.role === 'bashExecution' && message.excludeFromContext)
      ) {
        continue;
      }

      rows.push({id: sourceEntry.id, n: refs.get(sourceEntry.id), message, size: chars(message)});
    }
  }

  const system = getCurrentSystemMessage(projection.messages);
  const overhead = system ? chars(system) : 0;
  const total = tailSize(rows) + overhead + (preparation.previousSummary?.length ?? 0);
  const ratio = tokensBefore && total ? clamp(total / tokensBefore, 2, 6) : 4;
  // Reserve the fixed prompt/tool share when deciding how much history fits.
  const tailRatio = tokensBefore ? clamp((total - overhead) / tokensBefore, 2, ratio) : ratio;
  const cut = chooseCut(rows, target * tailRatio);
  const kept = rows.slice(cut);

  const result = summarize(
    rows.slice(0, cut),
    fileOps,
    Math.floor(budget * ratio),
    rules,
    previous,
  );

  if (!result || signal.aborted || result.summary.length + tailSize(kept) + overhead >= total) {
    return {cancel: true};
  }

  const details: Details = {
    ...result.details,
    stats: {ratio, kept: turns(kept), total: turns(rows)},
  };

  // With no retained messages Pi records the new compaction entry's own ID.
  return {
    compaction: {
      summary: result.summary,
      details,
      tokensBefore,
      firstKeptEntryId: rows[cut]?.id as string,
    },
  };
};

export const notify = (
  {compactionEntry, fromExtension}: SessionCompactEvent,
  ctx: ExtensionContext,
): void => {
  const {details, tokensBefore, summary} = compactionEntry as Previous;

  if (!ctx.hasUI || !fromExtension || details?.compactor !== 'tool-recall') {
    return;
  }

  const {ratio, kept, total} = details.stats;
  const {messages} = ctx.sessionManager.buildSessionProjection();
  const after = Math.ceil(messages.reduce((n, m) => n + chars(m), 0) / ratio);
  const reduction = tokensBefore ? ` (${Math.round(100 * (after / tokensBefore - 1))}%)` : '';
  const text = `recall: ${format(tokensBefore)} → ~${format(after)} tokens${reduction} · summary ~${format(Math.ceil(summary.length / ratio))} · kept ${kept}/${total} turns`;
  // Pi clears and redraws the chat after session_compact.
  setImmediate(() => ctx.ui.notify(text, 'info'));
};
