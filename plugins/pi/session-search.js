import { spawn } from "node:child_process"
import { readdir, readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import os from "node:os"
import path from "node:path"

const piDir = process.env.PI_SESSION_DIR || path.join(os.homedir(), ".pi/agent/sessions")

let selfFile = path.join(os.homedir(), ".pi/agent/extensions/session-search.js")
try {
  selfFile = fileURLToPath(import.meta.url)
} catch {}

const day = (ms) => new Date(ms).toISOString().slice(0, 10)

function snippet(text, query) {
  const flat = String(text).replace(/\s+/g, " ").trim()
  const at = flat.toLowerCase().indexOf(query.toLowerCase())
  const start = Math.max(0, at - 60)
  const end = Math.min(flat.length, (at < 0 ? 0 : at) + query.length + 100)
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`
}

function textBlocks(content) {
  if (typeof content === "string") return [content]
  if (!Array.isArray(content)) return []
  return content
    .filter((part) => part && part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
}

async function listJsonl(dir) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const files = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...(await listJsonl(full)))
    else if (entry.name.endsWith(".jsonl")) files.push(full)
  }
  return files
}

// shortcut: scans every pi session file per query. If that gets slow, build an
// FTS/SQLite index beside the extension and invalidate it on mtime.
async function scan(query, limit) {
  const needle = query.toLowerCase()
  const files = await listJsonl(piDir)
  const sessions = []

  for (const file of files) {
    let lines
    try {
      lines = (await readFile(file, "utf8")).split("\n")
    } catch {
      continue
    }
    let header
    let name = ""
    let firstUser = ""
    let latest = 0
    const hits = []

    for (const line of lines) {
      if (!line.trim()) continue
      let entry
      try {
        entry = JSON.parse(line)
      } catch {
        continue
      }
      if (entry.type === "session") {
        header = entry
        latest = Math.max(latest, Date.parse(entry.timestamp) || 0)
        continue
      }
      if (entry.type === "session_info" && entry.name) {
        name = entry.name
        continue
      }
      if (entry.type !== "message" || !entry.message) continue
      const role = entry.message.role
      if (role !== "user" && role !== "assistant") continue
      const time = Number(entry.message.timestamp) || Date.parse(entry.timestamp) || 0
      if (time > latest) latest = time
      for (const text of textBlocks(entry.message.content)) {
        if (role === "user" && !firstUser) firstUser = text
        if (!text.toLowerCase().includes(needle)) continue
        hits.push({
          role: role === "user" ? "you" : "assistant",
          time,
          text: snippet(text, query),
        })
      }
    }

    const title = name || firstUser.replace(/\s+/g, " ").trim().slice(0, 80) || path.basename(file, ".jsonl")
    if (!hits.length && !title.toLowerCase().includes(needle)) continue

    sessions.push({
      id: header?.id || path.basename(file, ".jsonl"),
      path: file,
      title,
      directory: String(header?.cwd || "").replace(os.homedir().replaceAll("\\", "/"), "~"),
      updated: latest,
      total: hits.length + (title.toLowerCase().includes(needle) ? 1 : 0),
      matches: hits.slice(0, 5),
    })
  }

  sessions.sort((a, b) => b.updated - a.updated)
  return { sessions: sessions.slice(0, limit) }
}

function run(command, args, stdin, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => {
      child.kill()
      finish({ error: "timed out" })
    }, timeoutMs)
    child.stdout.on("data", (data) => (stdout += data))
    child.stderr.on("data", (data) => (stderr += data))
    child.on("error", (error) => finish({ error: error.message }))
    child.stdin.on("error", () => {})
    child.on("close", (code) => {
      if (code === 0) return finish({ output: stdout })
      const clean = (text) =>
        text
          .trim()
          .split("\n")
          .filter((l) => l && !l.startsWith("(node:") && !/^Node\.js v/.test(l))
          .pop() || ""
      let detail = clean(stderr) || clean(stdout)
      try {
        const parsed = JSON.parse(detail)
        detail = parsed?.error?.message || parsed?.error || detail
      } catch {}
      finish({ error: detail || `exit ${code}` })
    })
    child.stdin.end(stdin)
  })
}

async function discoverPeers() {
  const env = String(process.env.SESSION_SEARCH_PEERS ?? "").trim()
  if (env) return { peers: env.split(",").map((name) => name.trim()).filter(Boolean) }

  const result = await run("hc", ["machine", "ls", "--json"], "", 10000)
  if (result.error) return { peers: [], error: result.error }
  try {
    const payload = JSON.parse(result.output.trim())
    const peers = (payload.machines || []).map((machine) => machine.name || machine.host).filter(Boolean)
    return { peers }
  } catch {
    return { peers: [], error: "unreadable hc machine list" }
  }
}

async function searchAll(query, limit) {
  const self = os.hostname()
  const selfKey = self.toLowerCase()
  const searched = [self]
  const failed = []
  const sessions = []

  const local = await scan(query, limit)
  for (const session of local.sessions) sessions.push({ ...session, device: self, local: true })

  const discovery = await discoverPeers()
  if (discovery.error) failed.push(`hc (${discovery.error})`)
  const remote = discovery.peers.filter((peer) => peer.toLowerCase() !== selfKey)

  if (remote.length) {
    const source = await readFile(selfFile, "utf8")
    const runner = `globalThis.__PI_SEARCH_PAYLOAD__ = ${JSON.stringify({ query, limit })};\n${source}`
    const results = await Promise.all(
      remote.map((peer) =>
        run("hc", ["exec", "-i", "--on", peer, "node", "--input-type=module", "-"], runner),
      ),
    )
    results.forEach((result, index) => {
      const peer = remote[index]
      searched.push(peer)
      if (result.error) {
        failed.push(`${peer} (${result.error})`)
        return
      }
      try {
        const line = (result.output || "").trim().split("\n").filter(Boolean).pop() || "{}"
        const report = JSON.parse(line)
        if (report.error) {
          failed.push(`${peer} (${report.error})`)
          return
        }
        for (const session of report.sessions) {
          sessions.push({ ...session, device: report.device || peer, local: false })
        }
      } catch {
        failed.push(`${peer} (unreadable output)`)
      }
    })
  }

  sessions.sort((a, b) => b.updated - a.updated)
  return { searched, failed, sessions: sessions.slice(0, limit) }
}

if (globalThis.__PI_SEARCH_PAYLOAD__) {
  const payload = globalThis.__PI_SEARCH_PAYLOAD__
  scan(String(payload.query), Number(payload.limit) || 10)
    .then((report) =>
      process.stdout.write(JSON.stringify({ device: os.hostname(), sessions: report.sessions }) + "\n"),
    )
    .catch((error) =>
      process.stdout.write(
        JSON.stringify({ device: os.hostname(), error: String(error?.message ?? error), sessions: [] }) + "\n",
      ),
    )
}

export default function (pi) {
  pi.registerCommand("search-sessions", {
    description: "Search pi session history across devices",
    handler: async (args, ctx) => {
      if (!ctx.hasUI) return

      let query = String(args ?? "").trim()
      if (!query) {
        query = (await ctx.ui.input("Search pi sessions:", "text in prompts and replies"))?.trim() ?? ""
      }
      if (!query) return

      let report
      try {
        report = await searchAll(query, 15)
      } catch (error) {
        ctx.ui.notify(`Search failed: ${error?.message ?? error}`, "error")
        return
      }
      if (report.failed.length) {
        ctx.ui.notify(`Not searched: ${report.failed.join(", ")}`, "warning")
      }
      if (!report.sessions.length) {
        ctx.ui.notify(`No pi sessions matching "${query}"`, "info")
        return
      }

      const labels = report.sessions.map((session, index) => {
        const text = `${index + 1}. ${session.title} — ${session.device} · ${session.directory} · ${day(session.updated)}`
        return text.length > 140 ? `${text.slice(0, 139)}…` : text
      })
      const choice = await ctx.ui.select(`Found ${report.sessions.length} pi sessions`, labels)
      if (!choice) return

      const index = Number(String(choice).match(/^(\d+)\./)?.[1]) - 1
      const session = report.sessions[index]
      if (!session) return

      if (!session.local) {
        ctx.ui.notify(
          `${session.title} — ${session.device} · ${session.directory}\n${session.matches[0]?.text ?? ""}`,
          "info",
        )
        return
      }
      if (session.path === ctx.sessionManager.getSessionFile()) {
        ctx.ui.notify("Already in that session", "info")
        return
      }

      try {
        await ctx.switchSession(session.path, {
          withSession: async (next) => next.ui.notify(`Switched: ${session.title}`, "info"),
        })
      } catch (error) {
        ctx.ui.notify(`Could not switch: ${error?.message ?? error}`, "error")
      }
    },
  })
}
