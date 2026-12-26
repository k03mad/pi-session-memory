import type {ExtensionAPI} from '@earendil-works/pi-coding-agent';

import {compact, notify} from './compact/handler.ts';
import {loadRules, rulesFor} from './lib/config.ts';
import {renderCall, renderResult} from './recall/render.ts';
import {parameters, recall} from './recall/tool.ts';

export default function sessionMemory(pi: ExtensionAPI): void {
  let rules = rulesFor();

  pi.on('session_start', async (_event, ctx) => {
    const settings = await loadRules();
    rules = settings ?? rulesFor();

    if (!settings && ctx.hasUI) {
      ctx.ui.notify('session-memory: Invalid ext-config.json settings. Using defaults.', 'warning');
    }
  });

  pi.on('session_before_compact', (event, ctx) => {
    try {
      return compact(event, ctx, rules);
    } catch {
      // An unhandled hook error would hand the transcript to the default LLM compactor.
      if (ctx.hasUI) {
        ctx.ui.notify('session-memory: Local compaction failed. Compaction cancelled.', 'error');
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
    execute(_id, args, signal, _onUpdate, ctx) {
      return Promise.resolve(recall(args, ctx.sessionManager, signal));
    },
    renderCall,
    renderResult,
  });
}
