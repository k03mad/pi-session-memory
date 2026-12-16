<p align="center">
  <a href="https://github.com/k03mad/pi-cmd-btw">btw</a>
  <a href="https://github.com/k03mad/pi-cmd-context">context</a>&thinsp;│&thinsp;<a href="https://github.com/k03mad/pi-tool-background">background</a>
  <strong><code>recall</code></strong>
  <a href="https://github.com/k03mad/pi-tool-todo">todo</a>
  <a href="https://github.com/k03mad/pi-tool-web">web</a>&thinsp;│&thinsp;<a href="https://github.com/k03mad/pi-ui-bell">bell</a>
  <a href="https://github.com/k03mad/pi-ui-clean-copy">copy</a>
  <a href="https://github.com/k03mad/pi-ui-edit">edit</a>
  <a href="https://github.com/k03mad/pi-ui-footer">footer</a>
  <a href="https://github.com/k03mad/pi-ui-timer">timer</a>&thinsp;│&thinsp;<a href="https://github.com/k03mad/pi-session-name">name</a>
  <a href="https://github.com/k03mad/pi-session-temp">temp</a>&thinsp;│&thinsp;<a href="https://github.com/k03mad/pi-openai-fast">fast</a>&thinsp;│&thinsp;<a href="https://github.com/k03mad/pi-config-backup">backup</a>&thinsp;│&thinsp;<a href="https://github.com/k03mad/pi-prompt-code-audit">audit</a>
  <a href="https://github.com/k03mad/pi-prompt-codex-image">image</a>
</p>

# Pi Tool Recall

[Pi](https://pi.dev) compacts long sessions without an extra model request and can look up the original conversation when the summary leaves something out.

![Pi using recall after compaction to find out why the activity feed uses cursor pagination instead of offsets](./screenshot.png)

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
- `shellTools`, `readTools` and `editTools` identify additional tools by name. Shell tools supply a `command`; file tools supply `path`, `file_path` or `paths`.

## Acknowledgments

Inspired by [@sting8k](https://github.com/sting8k)’s [pi-vcc](https://github.com/sting8k/pi-vcc).
