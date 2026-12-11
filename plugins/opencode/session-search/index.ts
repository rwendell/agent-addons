import { Plugin } from "@opencode/plugin"
import { day, runSearch } from "./run.ts"

export default Plugin.define({
  id: "session-search",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.add({
        name: "session_search",
        description:
          "Search the full text (user prompts and assistant replies) of OpenCode sessions on all of the user's devices, not just titles. Use for questions like 'where did I...', 'find the session about...', or any reference to past conversations. Returns matching sessions with snippets, date, device, project, and session ID.",
        options: { codemode: true },
        input: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "Case-insensitive text to find. A distinctive phrase works best.",
            },
            device: {
              type: "string",
              description: "Optional hc machine name to search only.",
            },
            limit: {
              type: "integer",
              minimum: 1,
              maximum: 20,
              description: "Maximum sessions to return (default 10).",
            },
          },
          required: ["query"],
          additionalProperties: false,
        },
        execute: async (raw) => {
          const input = raw as { query?: string; device?: string; limit?: number }
          const query = String(input.query ?? "").trim()
          if (!query) return { content: "session_search needs a query." }

          const limit = Math.min(Math.max(Number(input.limit) || 10, 1), 20)
          let report
          try {
            report = await runSearch(query, { limit, device: input.device })
          } catch (error) {
            return { content: `session_search failed: ${(error as Error).message}` }
          }
          if (report.error) return { content: report.error }

          const footer = report.failed.length
            ? `\n\nNot searched: ${report.failed.join(", ")}.`
            : ""
          if (!report.sessions.length) {
            return {
              content: `No sessions matching "${query}" on ${report.searched.join(", ")}.${footer}`,
            }
          }

          const lines = [
            `Found ${report.sessions.length} session${report.sessions.length === 1 ? "" : "s"} (${report.sessions.reduce((n, s) => n + s.total, 0)} matches) for "${query}":`,
          ]
          report.sessions.forEach((session, index) => {
            lines.push(
              "",
              `${index + 1}. ${session.title} — ${session.device} · ${session.directory} · ${day(session.updated)}`,
            )
            for (const match of session.matches.filter((m) => m.role !== "title").slice(0, 2)) {
              const label = match.role === "you" ? "you" : "assistant"
              lines.push(`   ${label}: "${match.text}"`)
            }
            if (session.total > 2) lines.push(`   (${session.total} matches)`)
            lines.push(`   session: ${session.id}`)
          })
          return { content: lines.join("\n") + footer }
        },
      })
    })
  },
})
