import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"

export interface Match {
  role: string
  time: number
  text: string
}

export interface Session {
  id: string
  title: string
  directory: string
  updated: number
  total: number
  matches: Match[]
  device: string
  local: boolean
}

export interface Report {
  device: string
  searched: string[]
  failed: string[]
  sessions: Session[]
  error?: string
}

const searchScript = fileURLToPath(new URL("./search.mjs", import.meta.url))

export function runSearch(
  query: string,
  options: { limit?: number; device?: string; timeoutMs?: number } = {},
): Promise<Report> {
  const args = [searchScript, query, "--limit", String(options.limit ?? 10)]
  if (options.device) args.push("--device", options.device)

  return new Promise((resolve, reject) => {
    const child = spawn("node", args, { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(() => reject(new Error("search timed out")))
    }, options.timeoutMs ?? 30000)
    child.stdout.on("data", (data) => (stdout += data))
    child.stderr.on("data", (data) => (stderr += data))
    child.on("error", (error) => finish(() => reject(error)))
    child.on("close", (code) => {
      finish(() => {
        if (code !== 0) {
          const line =
            stderr
              .trim()
              .split("\n")
              .filter((l) => l && !l.startsWith("(node:") && !/^Node\.js v/.test(l))
              .pop() || `exit ${code}`
          return reject(new Error(line))
        }
        try {
          const line = stdout.trim().split("\n").filter(Boolean).pop() || "{}"
          resolve(JSON.parse(line) as Report)
        } catch {
          reject(new Error("unreadable search output"))
        }
      })
    })
  })
}

export const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
