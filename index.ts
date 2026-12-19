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
    description:
      'Retrieve session history, including before compaction. Use exactly one of query, range or expand.',
    promptSnippet: 'Retrieve earlier session history',
    parameters,
    prepareArguments,
    execute(_id, args, signal, _onUpdate, ctx) {
      return Promise.resolve(recall(args, ctx.sessionManager, signal));
    },
    renderCall,
    renderResult,
  });
}
