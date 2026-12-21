# @alexzzzz/opencode-btw-followups

An OpenCode plugin that gives side questions a thread of their own.

[![npm](https://img.shields.io/npm/v/@alexzzzz/opencode-btw-followups)](https://www.npmjs.com/package/@alexzzzz/opencode-btw-followups)

## Contents

- [What does it do?](#what-does-it-do)
- [Why use it?](#why-use-it)
- [Getting started](#getting-started)
  - [Keyboard shortcuts](#keyboard-shortcuts)
- [Working in the window](#working-in-the-window)
  - [Reasoning in side answers](#reasoning-in-side-answers)
  - [OpenCode Desktop](#opencode-desktop)
- [Things to keep in mind](#things-to-keep-in-mind)
- [Agent instructions](#agent-instructions)
  - [Install](#install)
  - [Update](#update)
  - [Remove](#remove)
- [License](#license)

## What does it do?

The plugin replaces OpenCode's built-in `/btw` with a separate window for side questions. It keeps every question and answer in that window and sends the whole thread with each new question. Follow-up questions build on earlier answers, while your main session stays untouched.

## Why use it?

The built-in `/btw` answers one question, then forgets the exchange. A follow-up starts from scratch. Asking a side question in the main session also adds the question and answer to the session's context and transcript, which is not always what you want.

If you only have one question to ask, the built-in `/btw` is all you need.

## Getting started

In the session prompt, type `/btw` followed by your question:

```text
/btw why does the ci fail on the second test?
```

If you'd rather open the window first, run `/btw` on its own, then type your question inside the window.

### Keyboard shortcuts

From a session, you can use these shortcuts:

1. Press `Ctrl+Up` to open the window.
2. Press `Ctrl+Up` again to open the quick prompts. Use `Up` and `Down` to choose one, then press `Enter`, or click a question.
3. Press `Ctrl+Down` to close the quick prompts.
4. Press `Ctrl+Down` again to close the window.
5. Press `Ctrl+Shift+C` to copy the whole side thread. The command palette also has "Copy the whole side thread".

The same shortcuts work in subagent sessions, so you can ask your subagents side questions, too.

## Working in the window

Ask follow-up questions as you would in a normal chat. Each new question includes the earlier questions and answers, so the model has the context it needs.

Use `PageUp`, `PageDown`, or the mouse wheel to read a long thread. Click a completed part of an answer to copy that section. A click during the answer's reveal copies nothing. To copy the whole thread, press `Ctrl+Shift+C`, choose "Copy the whole side thread" from the command palette, or use `copy thread`. Releasing a text selection over `copy thread` keeps the selection instead of replacing it. To clear the thread, press `Delete` twice while the input field is empty and no answer is active. With text in the field, `Delete` stays a forward delete. It also leaves the thread alone while the quick prompts are open.

The quick prompt list wraps on a narrow terminal. On a short terminal, it uses the rows above the composer and scrolls to keep the chosen prompt visible.

If you close the window while an answer is being prepared and stay in that session, the window opens again when the answer lands. If you move to another session, it leaves you there. A `btw` badge shows below the input field while questions are waiting, an answer is being prepared, or a request has failed; click it to open the window for that session. You can close the window at any time and come back to it with `Ctrl+Up` or `/btw`.

If an answer is empty or a request throws an error, the queue pauses. The failed question and every question behind it stay visible, and opening the window again keeps the error. Press `Enter` with an empty input field or click `retry question` to retry. Asking a new question also acknowledges the error and resumes the saved queue in order.

### Reasoning in side answers

Side answers use the least reasoning the model offers by default: `off` when it can disable reasoning, otherwise the cheapest level such as `low` or `minimal`. Click the header cell to switch to `reasoning as is`, which follows your session's own reasoning.

### OpenCode Desktop

The same package also runs in OpenCode Desktop. Install it the same way, and keep `-opencode.btw` in the plugins list so the built-in `/btw` stays off.

In a desktop session, type `/btw` followed by your question, or run `Ask a follow-up question` from the command palette. To open the window without a question, run `Open the side thread`, press `Ctrl+Alt+Shift+B` (`Cmd+Option+Shift+B` on macOS), or click the `btw` pill above the composer while work is waiting. The pill shows when a question is in flight, queued, or failed and the window is closed.

The desktop window keeps the same thread, queue, reveal, quick prompts, retry, draft restore, reasoning toggle, whole-thread copy, and two-step clear as the terminal window. Click `copy thread` in the footer or run `Copy the whole side thread` from the command palette. The composer sends on `Enter`; `Shift+Enter` adds a line. `Up` and `Down` recall earlier side questions at the ends of the field, and `Delete` twice in an empty field clears the thread after the warning.

For a local checkout, run `bun run deploy`. It builds the desktop bundle from the current sources
and copies it beside the terminal sources in the config plugin directory. Reload or restart
OpenCode Desktop after deploying so it picks up the new bundle.

## Things to keep in mind

- **Model and context:** The window uses the same model as your session. Each new question sends the whole side thread, so a long thread uses more context. If your session is already close to its context limit, a side question may fail. Side questions and answers stay out of the session's context and transcript.
- **Tools:** The model cannot use tools in the side window. It cannot read files, run commands, or take other actions. If it tries to use a tool, the answer may fail, and the window shows the question that failed.
- **Storage:** Threads are kept in memory only. They are lost when OpenCode stops or when you delete the session.
- **Terminal:** The terminal window needs a terminal that is at least 15 rows tall.
- **Desktop:** The desktop window opens as a dialog over the session. The `btw` pill appears above the composer when work is outstanding and the window is down.

## Agent instructions

### Install

```text
Goal: install @alexzzzz/opencode-btw-followups and make `/btw` use it instead of the built-in command.

1. Run `opencode debug paths config`. Use the printed directory as `<config>`.
2. Run `opencode plugin add @alexzzzz/opencode-btw-followups`.
3. Open `<config>/cli.json` and add `-opencode.btw` to `plugins`. Keep every other entry. This turns off the built-in `/btw`; without it both answer the same command.
4. Run `opencode plugin list` and check that `btw-followups` is listed.
5. Run `opencode reload`.
6. Ask the user to run `/btw` and check that the plugin window opens in the terminal and in OpenCode Desktop.

Done when `/btw` opens the plugin window in both the terminal and OpenCode Desktop.

The path command reports the directory OpenCode uses, including `XDG_CONFIG_HOME` and `OPENCODE_CONFIG_DIR` when they are set. If `cli.json` is missing, create it with `{"$schema":"https://opencode.ai/v2/cli.json","plugins":["*","-opencode.btw"]}`. If a command fails, report it instead of guessing.
```

### Update

```text
Run `opencode plugin update @alexzzzz/opencode-btw-followups`.
```

### Remove

```text
Goal: remove @alexzzzz/opencode-btw-followups and restore the built-in `/btw`.

1. Run `opencode plugin remove @alexzzzz/opencode-btw-followups`.
2. Run `opencode debug paths config`. Use the printed directory as `<config>`.
3. Open `<config>/cli.json` and remove `-opencode.btw` from `plugins`. Keep every other entry. This lets the built-in `/btw` load again.
4. Run `opencode plugin list` and check that `btw-followups` is gone.
5. Run `opencode reload`.
6. Ask the user to run `/btw` and check that the built-in command opens in the terminal and in OpenCode Desktop.

Done when `/btw` opens the built-in command in both the terminal and OpenCode Desktop.

If `cli.json` is missing, the built-in `/btw` is already on. If `btw-followups` still appears with a local path, report it and do not delete files. If a command fails, report it instead of guessing.
```

## License

[WTFPL v2](LICENSE)
