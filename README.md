# Agent addons

Small, harness-agnostic skills and plugins for coding agents, by
[rwendell](https://github.com/rwendell).

## Skills

### `auto-rename`

Keeps the session title in sync with the current task. It triggers on a new
topic, a topic change, "change name", "rename session", or a title that no
longer matches. It uses the harness's own session-title tool; in OpenCode that
is `opencode.session.rename`.

### `background-polling`

Runs polling, watching, and other long-running commands in the background so
the session stays free for other work. It also covers relying on completion
notifications instead of foreground sleep loops.

### Install a skill

With the skills CLI:

```sh
npx skills add rwendell/agent-addons@auto-rename
npx skills add rwendell/agent-addons@background-polling
```

Or copy a skill folder into your agent's skills directory, for example:

```sh
cp -R skills/auto-rename ~/.agents/skills/
```

## Plugins

Plugins are grouped by harness. They are ordinary local plugins: copy or
symlink the directory into the harness's plugin location. The OpenCode and pi
variants are independent; there is no shared index or daemon.

### OpenCode

#### `session-search`

Full-text search across OpenCode sessions on every machine registered with
[`hc`](https://github.com/rwendell/herdr-core). It searches session titles, user
prompts, and assistant replies, not just titles.

- `/search-sessions` or the **Search sessions** command palette entry.
- Prompts for a query, then lists matches with device, project, date, and a
  snippet.
- Enter opens a local match; a remote match shows its details and session ID.
- Also registers the `session_search` tool for the agent.

Requires Node 22+ and OpenCode. Cross-device search also requires `hc`; local
search works without it.

Peers come from `hc machine ls --json`, with the local machine skipped. To use
a fixed list instead, set `SESSION_SEARCH_PEERS` in the environment that
launches OpenCode:

```sh
SESSION_SEARCH_PEERS="host1,host2"
```

Install:

```sh
ln -s "$PWD/plugins/opencode/session-search" ~/.config/opencode/plugins/session-search
```

On Windows, copy the folder instead of symlinking. Run `/reload` in OpenCode,
or restart it, after installing.

#### `rename-toast`

Shows a toast when a session is renamed after its first title.

```sh
ln -s "$PWD/plugins/opencode/rename-toast" ~/.config/opencode/plugins/rename-toast
```

### pi

#### `session-search`

Full-text search of pi session history across every `hc` machine. It reads pi's
JSONL session files (`~/.pi/agent/sessions`), so it searches pi prompts,
replies, and session names, not OpenCode history.

- `/search-sessions` prompts for a query and lists matches.
- Enter switches to a local pi session.
- A remote match shows its device, project, and a snippet.

Requires Node 22.19+ and pi. Cross-device search also requires `hc`; local
search works without it. Peers come from `hc machine ls --json`; override with
`SESSION_SEARCH_PEERS` in the environment that launches pi.

Install:

```sh
ln -s "$PWD/plugins/pi/session-search.js" ~/.pi/agent/extensions/session-search.js
```

On Windows, copy the file instead of symlinking. Run `/reload` in pi, or
restart it, after installing.

## License

MIT
