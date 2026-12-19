[cmd-btw](https://github.com/k03mad/pi-cmd-btw/blob/master/README.md) · [cmd-context](https://github.com/k03mad/pi-cmd-context/blob/master/README.md)\
[prompt-code-audit](https://github.com/k03mad/pi-prompt-code-audit/blob/master/README.md) · [prompt-codex-image](https://github.com/k03mad/pi-prompt-codex-image/blob/master/README.md) · [prompt-deps-rollout](https://github.com/k03mad/pi-prompt-deps-rollout/blob/master/README.md)\
[tool-background](https://github.com/k03mad/pi-tool-background/blob/master/README.md) · **`tool-recall`** · [tool-reload](https://github.com/k03mad/pi-tool-reload/blob/master/README.md) · [tool-todo](https://github.com/k03mad/pi-tool-todo/blob/master/README.md) · [tool-web](https://github.com/k03mad/pi-tool-web/blob/master/README.md)\
[ui-bell](https://github.com/k03mad/pi-ui-bell/blob/master/README.md) · [ui-clean-copy](https://github.com/k03mad/pi-ui-clean-copy/blob/master/README.md) · [ui-edit](https://github.com/k03mad/pi-ui-edit/blob/master/README.md) · [ui-footer](https://github.com/k03mad/pi-ui-footer/blob/master/README.md) · [ui-rounded](https://github.com/k03mad/pi-ui-rounded/blob/master/README.md) · [ui-shell](https://github.com/k03mad/pi-ui-shell/blob/master/README.md) · [ui-sidebar](https://github.com/k03mad/pi-ui-sidebar/blob/master/README.md) · [ui-timer](https://github.com/k03mad/pi-ui-timer/blob/master/README.md)\
[session-name](https://github.com/k03mad/pi-session-name/blob/master/README.md) · [session-temp](https://github.com/k03mad/pi-session-temp/blob/master/README.md)\
[agents-md](https://github.com/k03mad/pi-agents-md/blob/master/README.md) · [config-backup](https://github.com/k03mad/pi-config-backup/blob/master/README.md) · [openai-fast](https://github.com/k03mad/pi-openai-fast/blob/master/README.md)

# [Pi Tool Recall](https://pi.dev/packages/@k03mad/pi-tool-recall)

[Pi](https://pi.dev) compacts long sessions without an extra model request and can look up the original conversation when the summary leaves something out.

![Pi using recall after compaction to find out why the activity feed uses cursor pagination instead of offsets](https://raw.githubusercontent.com/k03mad/pi-tool-recall/master/screenshot.svg)

## Install

```bash
pi install npm:@k03mad/pi-tool-recall
```

## Features

- Automatic compaction and `/compact` keep recent messages and summarize earlier requests, file changes, commits and tool calls locally. The summary links back to numbered messages.
- Pi can search the current branch by keyword or regular expression, read the surrounding conversation and retrieve the original edits or tool results, even after you resume a session.
- After compaction, Pi shows the estimated token savings and how many recent turns it kept.

Compaction is extractive: `/compact` doesn’t use custom instructions. The summary and any messages Pi retrieves become part of the model’s context as usual.

## Configuration

To extend the default lists, add a `tool-recall` section to `~/.pi/agent/ext-config.json`. Names are literal, not regular expressions.

```json
{
  "tool-recall": {
    "buildCommands": ["make test", "dotnet build"],
    "workflowCommands": ["glab mr"],
    "groupById": ["glab mr view"],
    "vcs": ["hg"],
    "shellTools": ["run_shell"],
    "readTools": ["read_file"],
    "editTools": ["replace_text"]
  }
}
```

- `buildCommands` and `workflowCommands` give matching commands higher priority in the summary. `groupById` groups repeated lookups by the numeric ID following a command.
- `vcs` recognizes additional Git-style commands such as `hg commit -m`.
- `shellTools`, `readTools` and `editTools` identify additional tools by name. Shell tools supply a `command`; file tools supply `path` or `paths`.

## Acknowledgments

Inspired by [@sting8k](https://github.com/sting8k)’s [pi-vcc](https://github.com/sting8k/pi-vcc).
