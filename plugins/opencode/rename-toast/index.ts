import { Plugin } from "@opencode/plugin"

// Server part exists only so the TUI part beside it gets discovered.
export default Plugin.define({
  id: "rename-toast",
  setup() {},
})
