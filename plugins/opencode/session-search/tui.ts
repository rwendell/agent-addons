import { Plugin } from "@opencode/plugin/tui"
import { day, runSearch } from "./run.ts"

async function openSearch(context: any, input?: string) {
  let query = String(input ?? "").trim()
  if (!query) {
    query =
      (
        await context.ui.dialog.prompt({
          title: "Search sessions",
          placeholder: "Text in prompts and replies",
        })
      )?.trim() ?? ""
  }
  if (!query) return

  let report
  try {
    report = await runSearch(query, { limit: 15 })
  } catch (error) {
    context.ui.toast.show({
      message: `Search failed: ${(error as Error).message}`,
      variant: "error",
      duration: 5000,
    })
    return
  }
  if (report.error) {
    context.ui.toast.show({ message: report.error, variant: "warning", duration: 5000 })
    return
  }
  if (report.failed.length) {
    context.ui.toast.show({
      message: `Not searched: ${report.failed.join(", ")}`,
      variant: "warning",
      duration: 5000,
    })
  }
  if (!report.sessions.length) {
    await context.ui.dialog.alert({
      title: "No sessions",
      message: `Nothing matched "${query}" on ${report.searched.join(", ")}.`,
    })
    return
  }

  const options = report.sessions.map((session, index) => {
    const match = session.matches.find((m) => m.role !== "title")
    return {
      title: session.title,
      value: String(index),
      description: [session.device, session.directory, day(session.updated), match?.text]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 200),
      category: session.device,
    }
  })
  const value = await context.ui.dialog.select({
    title: `Found ${report.sessions.length} sessions for "${query}"`,
    options,
  })
  if (value == null) return

  const session = report.sessions[Number(value)]
  if (!session) return
  if (session.local) {
    context.ui.router.navigate({ type: "session", sessionID: session.id })
    return
  }

  const match = session.matches.find((m) => m.role !== "title")
  await context.ui.dialog.alert({
    title: session.title,
    message: `${session.device} · ${session.directory} · ${day(session.updated)}\n\n${match?.text ?? ""}\n\nSession: ${session.id}`,
  })
}

export default Plugin.define({
  id: "session-search.tui",
  setup(context) {
    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "session-search.open",
          title: "Search sessions",
          group: "Sessions",
          palette: true,
          slash: { name: "search-sessions", arguments: true },
          run: (input) => openSearch(context, input),
        },
      ],
      bindings: ["session-search.open"],
    }))
  },
})
