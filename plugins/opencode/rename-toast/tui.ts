import { Plugin } from "@opencode/plugin/tui"

export default Plugin.define({
  id: "rename-toast.tui",
  setup(context) {
    // Seed with sessions that already have a title, so their next change is a rename.
    const titled = new Set(
      context.data.session.list()
        .filter((session) => session.title)
        .map((session) => session.id),
    )

    return context.data.on("session.renamed", (event) => {
      if (!titled.has(event.data.sessionID)) {
        // First title is session-init naming; only later changes are renames.
        titled.add(event.data.sessionID)
        return
      }
      context.ui.toast.show({
        message: `Renamed: ${event.data.title}`,
        variant: "info",
        duration: 2500,
      })
    })
  },
})
