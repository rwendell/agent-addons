---
name: background-polling
description: Always run polling, watching, or long-running tasks in the background so the session remains unblocked for parallel work.
---

# Background Polling & Long-Running Tasks

Whenever you need to run a command that polls, waits, watches, or takes more than a few seconds (e.g., CI status checks, build watchers, dev servers, log tailing, deployment polling, or long test suites):

1. **Never block the foreground session.** If your shell/Bash tool supports a background flag (such as `run_in_background: true`), **always enable it** on the initial tool call instead of waiting for the user to press `<C-b>`.
2. **Avoid foreground sleep/poll loops.** Do not run `while true; do ... sleep ...; done` or `sleep` chains in the foreground. Start the polling script or watcher in the background, note its task/process ID, and immediately continue working on other pending tasks.
3. **React to completion notifications.** Rely on background task completion notifications or check the task's output file only when you are ready to process the result or have no other parallel work left to do.
