import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';

import {compact, notify} from './app/compact.ts';
import {loadRules, rulesFor} from './app/config.ts';
import {parameters, prepareArguments, recall} from './app/recall.ts';
import {renderCall, renderResult} from './app/render.ts';

export default function toolRecall(pi: ExtensionAPI): void {
  let rules = rulesFor();

  pi.on('session_start', async (_event, ctx) => {
    const settings = await loadRules();
    rules = settings ?? rulesFor();

    if (!settings && ctx.hasUI) {
      ctx.ui.notify('recall: Invalid ext-config.json settings. Using defaults.', 'warning');
    }
  });

  pi.on('session_before_compact', (event, ctx) => {
    try {
      return compact(event, ctx, rules);
    } catch {
      // An unhandled hook error would hand the transcript to the default LLM compactor.
      if (ctx.hasUI) {
        ctx.ui.notify('recall: Local compaction failed. Compaction cancelled.', 'error');
      }

      return {cancel: true};
    }
  });

  pi.on('session_compact', notify);

  pi.registerTool({
    name: 'recall',
    label: 'Recall',
    promptSnippet: 'Recall earlier parts of this session before saying the context is gone.',
    description: `Recall earlier parts of this session, including history before compaction.
Use it before saying the context is gone. Pick one per call:
- query: keyword or regex search, 5 results per page.
- range: [from, to], message previews in order, 20 per page.
- expand: [N, ...], full messages by index.
- query: "#N:path", file operation content from message N.
#N refers to message indices in summaries and search results.
Use page for pagination (starts at 1). Results are limited to 50 KB per page.`,
    parameters,
    prepareArguments,
    execute(_id, args, signal, _onUpdate, ctx) {
      return Promise.resolve(recall(args, ctx.sessionManager, signal));
    },
    renderCall,
    renderResult,
  });
}
