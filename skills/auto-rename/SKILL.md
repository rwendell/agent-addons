---
name: auto-rename
description: Keeps the session title matching the current task. Trigger on a new topic, a topic change, "change name", "rename session", or a stale title.
---

Trigger immediately when the user says "new topic", "topic change", "change the subject", "different question", "change name", "rename the session", or points out that the title no longer matches. Also trigger whenever the main objective shifts — a new task, bug or feature, or a vague prompt that has crystallized into a concrete goal.

Retitle the current session with a concise 3–5 word summary of the new objective.

Use the harness's own session-title tool. In OpenCode it is `opencode.session.rename` (older harnesses may expose `opencode_session_rename`). If there is no session-title tool, skip this silently; never invent one or edit session files by hand.

If the user explicitly says "new topic", rename before starting the new work. Do not announce the rename unless asked.
