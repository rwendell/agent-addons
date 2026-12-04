# Agent skills

Small, harness-agnostic skills for coding agents, by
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

## Install

With the skills CLI:

```sh
npx skills add rwendell/agent-skills@auto-rename
npx skills add rwendell/agent-skills@background-polling
```

Or copy a skill folder into your agent's skills directory, for example:

```sh
cp -R skills/auto-rename ~/.agents/skills/
```

## License

MIT
