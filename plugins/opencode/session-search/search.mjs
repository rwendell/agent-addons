#!/usr/bin/env node
// OpenCode session search across devices. Prints one JSON report.
//   node search.mjs "query" [--limit 10] [--device macchiato]
import { DatabaseSync } from "node:sqlite"
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import os from "node:os"
import path from "node:path"

function snippet(text, query) {
  const flat = String(text).replace(/\s+/g, " ").trim()
  const at = flat.toLowerCase().indexOf(query.toLowerCase())
  const start = Math.max(0, at - 60)
  const end = Math.min(flat.length, (at < 0 ? 0 : at) + query.length + 100)
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`
}

function scan(query, limit) {
  const dbPath = path.join(os.homedir(), ".local/share/opencode/opencode.db")
  if (!existsSync(dbPath)) return { sessions: [] }
  let db
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
  } catch (error) {
    return { error: `cannot open ${dbPath}: ${error.message}`, sessions: [] }
  }

  const like = `%${query.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
  const sql = `
WITH hits AS (
  SELECT s.id AS id, s.title AS title, s.directory AS directory,
         s.time_updated AS time, 'title' AS role, s.title AS text
  FROM session_v2 s WHERE s.title LIKE ? ESCAPE '\\'
  UNION ALL
  SELECT s.id, s.title, s.directory, m.time_created, 'you', json_extract(m.data, '$.text')
  FROM session_message m JOIN session_v2 s ON s.id = m.session_id
  WHERE m.type = 'user' AND json_extract(m.data, '$.text') LIKE ? ESCAPE '\\'
  UNION ALL
  SELECT s.id, s.title, s.directory, p.time_created, 'assistant', json_extract(p.data, '$.text')
  FROM session_part p JOIN session_v2 s ON s.id = p.session_id
  WHERE p.type = 'text' AND json_extract(p.data, '$.text') LIKE ? ESCAPE '\\'
)
SELECT * FROM (
  SELECT *, COUNT(*) OVER (PARTITION BY id) AS total,
         MAX(time) OVER (PARTITION BY id) AS latest,
         ROW_NUMBER() OVER (PARTITION BY id ORDER BY time DESC) AS rn
  FROM hits
) WHERE rn <= 5 ORDER BY latest DESC LIMIT 600`

  let rows
  try {
    rows = db.prepare(sql).all(like, like, like)
  } catch (error) {
    return { error: error.message, sessions: [] }
  }

  const home = os.homedir().replaceAll("\\", "/")
  const sessions = []
  const byId = new Map()
  for (const row of rows) {
    if (!row.text) continue
    let session = byId.get(row.id)
    if (!session) {
      session = {
        id: row.id,
        title: row.title || "(untitled)",
        directory: String(row.directory).replace(home, "~"),
        updated: row.latest,
        total: row.total,
        matches: [],
      }
      byId.set(row.id, session)
      sessions.push(session)
    }
    session.matches.push({ role: row.role, time: row.time, text: snippet(row.text, query) })
  }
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

function parse(output) {
  const line = output.trim().split("\n").filter(Boolean).pop() || "{}"
  return JSON.parse(line)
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

async function main() {
  const [queryArg, ...rest] = process.argv.slice(2)
  const query = String(queryArg ?? "").trim()
  if (!query) {
    process.stdout.write(JSON.stringify({ error: "empty query", sessions: [] }) + "\n")
    return
  }

  let limit = 10
  let device
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--limit") limit = Math.min(Math.max(Number(rest[++i]) || 10, 1), 50)
    else if (rest[i] === "--device") device = String(rest[++i] ?? "").toLowerCase()
  }

  const self = os.hostname()
  const selfKey = self.toLowerCase()
  const searched = []
  const failed = []
  const sessions = []

  const discovery = await discoverPeers()
  if (discovery.error) failed.push(`hc (${discovery.error})`)
  const remote = discovery.peers.filter((peer) => peer.toLowerCase() !== selfKey)
  const searchLocal = !device || device === selfKey
  const targets = remote.filter((peer) => !device || peer.toLowerCase() === device)
  if (!searchLocal && !targets.length) {
    process.stdout.write(
      JSON.stringify({
        error: `Unknown device "${device}". Available: ${[self, ...remote].join(", ")}.`,
        sessions: [],
      }) + "\n",
    )
    return
  }

  if (searchLocal) {
    searched.push(self)
    const local = scan(query, limit)
    if (local.error) failed.push(`${self} (${local.error})`)
    for (const session of local.sessions) sessions.push({ ...session, device: self, local: true })
  }

  if (targets.length) {
    const source = (await readFile(fileURLToPath(import.meta.url), "utf8")).replace(/^#!.*\n/, "")
    const runner = `globalThis.__OPENCODE_SEARCH_PAYLOAD__ = ${JSON.stringify({ query, limit })};\n${source}`
    const results = await Promise.all(
      targets.map((peer) =>
        run("hc", ["exec", "-i", "--on", peer, "node", "--input-type=module", "-"], runner),
      ),
    )
    results.forEach((result, index) => {
      const peer = targets[index]
      searched.push(peer)
      if (result.error) {
        failed.push(`${peer} (${result.error})`)
        return
      }
      try {
        const report = parse(result.output || "")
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
  process.stdout.write(
    JSON.stringify({ device: self, searched, failed, sessions: sessions.slice(0, limit) }) + "\n",
  )
}

if (globalThis.__OPENCODE_SEARCH_PAYLOAD__) {
  const payload = globalThis.__OPENCODE_SEARCH_PAYLOAD__
  const report = scan(String(payload.query), Number(payload.limit) || 10)
  process.stdout.write(
    JSON.stringify({ device: os.hostname(), error: report.error, sessions: report.sessions }) + "\n",
  )
} else {
  await main()
}
