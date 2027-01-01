import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

function configDir() {
  const override = process.env.XDG_CONFIG_HOME?.trim()
  if (override) return join(override, "opencode")
  return join(process.env.HOME || homedir(), ".config", "opencode")
}

function workspaceKey(directory) {
  if (!directory) return "global"
  const normalized = String(directory).replace(/\\/g, "/").replace(/\/+$/, "")
  return createHash("sha256").update(normalized || "/").digest("hex").slice(0, 16)
}

function descriptorCandidates(directory) {
  const key = workspaceKey(directory)
  const globalKey = workspaceKey(null)
  return [
    join(configDir(), `.mrc-agent-terminal-${key}.json`),
    join(configDir(), `.mrc-agent-terminal-${key}-vscode.json`),
    join(configDir(), `.mrc-agent-terminal-${globalKey}.json`),
    join(configDir(), `.mrc-agent-terminal-${globalKey}-vscode.json`),
  ]
}

async function readDescriptor(directory) {
  const candidates = descriptorCandidates(directory)
  for (const path of candidates) {
    try {
      const parsed = JSON.parse(await readFile(path, "utf8"))
      if (!parsed || typeof parsed !== "object") continue
      const port = Number(parsed.port)
      const token = typeof parsed.token === "string" ? parsed.token : ""
      if (!Number.isInteger(port) || port <= 0 || port > 65535 || !token) continue
      return { port, token }
    } catch {
      continue
    }
  }
  return null
}

function unavailable(reason) {
  return `Live terminal content is unavailable: ${reason}`
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const error = new Error("Aborted")
      error.name = "AbortError"
      reject(error)
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      const error = new Error("Aborted")
      error.name = "AbortError"
      reject(error)
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

function snapshotSignature(payload) {
  return JSON.stringify([
    payload.id ?? "",
    payload.name ?? "",
    payload.content ?? "",
    payload.selection ?? "",
    payload.lineCount ?? 0,
    payload.totalLines ?? 0,
  ])
}

async function requestTerminal(args, directory, signal) {
  const descriptor = await readDescriptor(directory)
  if (!descriptor) {
    return {
      error:
        "no terminal bridge is running. Open MRCode or Visual Studio Code and keep the MRCode Agent extension active.",
    }
  }
  const params = new URLSearchParams()
  if (typeof args?.terminalId === "string" && args.terminalId.trim()) {
    params.set("terminalId", args.terminalId.trim())
  }
  if (args?.maxLines !== undefined && args.maxLines !== null) {
    params.set("maxLines", String(args.maxLines))
  }
  if (typeof args?.includeSelection === "boolean") {
    params.set("includeSelection", String(args.includeSelection))
  }
  const query = params.toString()
  const url = `http://127.0.0.1:${descriptor.port}/terminal${query ? `?${query}` : ""}`
  const response = await fetch(url, {
    headers: { "x-mrc-token": descriptor.token },
    signal,
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    return {
      error: payload?.error || `terminal bridge returned HTTP ${response.status}`,
    }
  }
  if (!payload || typeof payload !== "object") {
    return { error: "terminal bridge returned an invalid response" }
  }
  return { payload }
}

function formatTerminalPayload(payload, waitNote) {
  if (!payload.available) {
    return unavailable(payload.error || "no terminal is open")
  }
  const name = typeof payload.name === "string" && payload.name ? payload.name : "Active terminal"
  const header = [
    `Terminal: ${name}${payload.active ? " (active)" : ""}`,
    payload.truncated ? `Showing the last ${payload.lineCount} of ${payload.totalLines} lines.` : "",
    waitNote || "",
  ]
    .filter(Boolean)
    .join("\n")
  const sections = [header]
  if (typeof payload.content === "string" && payload.content.trim()) {
    sections.push(`Output:\n${payload.content}`)
  }
  if (typeof payload.selection === "string" && payload.selection.trim()) {
    sections.push(`Selected text:\n${payload.selection}`)
  }
  const others = Array.isArray(payload.terminals)
    ? payload.terminals.filter((terminal) => terminal?.id && terminal.name)
    : []
  if (others.length > 1) {
    sections.push(
      `Open terminals: ${others
        .map((terminal) => `${terminal.name}${terminal.active ? " (active)" : ""}`)
        .join(", ")}`
    )
  }
  return sections.join("\n\n")
}

async function fetchTerminal(args, directory, signal) {
  try {
    const initial = await requestTerminal(args, directory, signal)
    if (initial.error) return unavailable(initial.error)
    let payload = initial.payload
    const waitSeconds = Math.max(
      0,
      Math.min(30, Number.isFinite(Number(args?.waitSeconds)) ? Math.floor(Number(args.waitSeconds)) : 0)
    )
    let waitNote = ""
    if (waitSeconds > 0) {
      const started = Date.now()
      const baseline = payload.available ? snapshotSignature(payload) : null
      const deadline = started + waitSeconds * 1000
      let changed = false
      while (Date.now() < deadline) {
        await delay(400, signal)
        const next = await requestTerminal(args, directory, signal)
        if (next.error) continue
        payload = next.payload
        if (!payload.available) continue
        const signature = snapshotSignature(payload)
        if (baseline === null || signature !== baseline) {
          changed = true
          break
        }
      }
      const elapsed = Math.max(1, Math.round((Date.now() - started) / 1000))
      waitNote = changed
        ? `New terminal output arrived after ${elapsed}s.`
        : `No new terminal output arrived within ${waitSeconds}s; showing the current buffer.`
    }
    return formatTerminalPayload(payload, waitNote)
  } catch (error) {
    if (error?.name === "AbortError") throw error
    return unavailable(error instanceof Error ? error.message : String(error))
  }
}

const MrcTerminalPlugin = {
  id: "mrc-terminal",
  async setup(ctx) {
    const directory = ctx?.location?.directory
    await ctx.tool.transform((editor) => {
      editor.add({
        name: "read_terminal",
        description:
          "Read the live buffer of an integrated terminal open in MRCode or Visual Studio Code. Use this when the user references terminal logs, test output, build errors, or a command that was just run in the terminal. Returns the most recent output; pass waitSeconds to block until new output arrives, or call again to get fresh output while a command is still running.",
        input: {
          type: "object",
          properties: {
            terminalId: {
              type: "string",
              description: "Optional terminal id to read. Omit to read the active terminal.",
            },
            maxLines: {
              type: "integer",
              minimum: 1,
              maximum: 2000,
              description: "Maximum number of recent lines to return (default 200).",
            },
            includeSelection: {
              type: "boolean",
              description: "Include the terminal's selected text when present (default true).",
            },
            waitSeconds: {
              type: "integer",
              minimum: 0,
              maximum: 30,
              description:
                "Wait up to this many seconds for new terminal output to arrive before returning (default 0). Call repeatedly to follow live logs.",
            },
          },
          additionalProperties: false,
        },
        execute: async (input, context) => {
          const content = await fetchTerminal(input ?? {}, directory, context?.signal)
          return { content }
        },
      })
    })
  },
}

export default MrcTerminalPlugin
