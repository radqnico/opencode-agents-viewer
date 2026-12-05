import type { Context } from "@opencode/plugin/tui/context"

export type Session = ReturnType<Context["data"]["session"]["list"]>[number]

export type Settings = {
  /** Render compact one-line tool summaries. */
  tools: boolean
  /** Show reasoning lines as `◇` text. */
  reasoning: boolean
  /** Show the subagent's title above its output. */
  title: boolean
}

export function readSettings(options: Readonly<Record<string, unknown>> | undefined): Settings {
  const source = options ?? {}
  return {
    tools: source.tools !== false,
    reasoning: source.reasoning !== false,
    title: source.title !== false,
  }
}

export function projectIDFor(context: Context, sessionID?: string): string | undefined {
  const focus = sessionID ? context.data.session.get(sessionID) : undefined
  if (focus?.projectID) return focus.projectID
  const directory = context.data.location.default().directory
  return context.data.session.list().find((session) => session.location?.directory === directory)?.projectID
}

export function runningSubagents(context: Context, projectID: string | undefined): Session[] {
  if (!projectID) return []
  return context.data.session
    .list()
    .filter((session) => session.parentID && session.projectID === projectID)
    .filter((session) => context.data.session.status(session.id) === "running")
    .sort((left, right) => (left.time?.created ?? 0) - (right.time?.created ?? 0))
}

export function elapsed(session: Session): string {
  const started = session.time?.busy ?? session.time?.created ?? Date.now()
  const seconds = Math.max(0, Math.floor((Date.now() - started) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes}m${String(seconds % 60).padStart(2, "0")}s`
}

export type VisionLineKind = "text" | "tool" | "thinking" | "cursor"

export type VisionLine = {
  readonly text: string
  readonly kind: VisionLineKind
}

export type Vision = {
  readonly lines: VisionLine[]
  readonly streaming: boolean
}

type AssistantMessage = {
  type: "assistant"
  time?: { completed?: number }
  content?: readonly unknown[]
}

function isAssistantMessage(value: unknown): value is AssistantMessage {
  if (!value || typeof value !== "object") return false
  const message = value as Record<string, unknown>
  return message.type === "assistant"
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

const INPUT_KEYS = ["filePath", "file_path", "path", "pattern", "command", "url", "query", "description", "title", "prompt", "name"]

export function inputSummary(input: unknown): string {
  if (typeof input === "string") return clip(input, 48)
  if (!isRecord(input)) return ""
  for (const key of INPUT_KEYS) {
    const value = input[key]
    if (typeof value === "string" && value.trim()) return clip(value, 48)
  }
  const first = Object.values(input).find((value) => typeof value === "string" && value.trim())
  return typeof first === "string" ? clip(first, 48) : ""
}

function clip(value: string, max: number): string {
  if (max <= 0) return ""
  const flat = value.replace(/\s+/g, " ").trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

function statusIcon(status: unknown): string {
  if (status === "completed") return "✓"
  if (status === "error") return "✗"
  if (status === "running") return "◐"
  return "·"
}

function createdAt(message: unknown): number {
  if (!isRecord(message) || !isRecord(message.time)) return 0
  return typeof message.time.created === "number" ? message.time.created : 0
}

/** Builds the full unfolding history, oldest first, with a live cursor at the end. */
export function buildVision(messages: readonly unknown[], settings: Settings): Vision {
  const ordered = [...messages].sort((left, right) => createdAt(left) - createdAt(right))
  const assistants = ordered.filter(isAssistantMessage)
  const raw: VisionLine[] = []
  let thinking = false

  for (const assistant of assistants) {
    for (const part of assistant.content ?? []) {
      if (!isRecord(part)) continue
      if (part.type === "text" && typeof part.text === "string") {
        for (const line of part.text.split("\n")) {
          const text = line.trim()
          if (text) raw.push({ text: `  ${text}`, kind: "text" })
        }
      } else if (part.type === "reasoning") {
        thinking = true
        if (settings.reasoning && typeof part.text === "string") {
          for (const line of part.text.split("\n")) {
            const text = line.trim()
            if (text) raw.push({ text: `  ◇ ${text}`, kind: "thinking" })
          }
        }
      } else if (part.type === "tool" && settings.tools) {
        const state = isRecord(part.state) ? part.state : {}
        const name = typeof part.name === "string" ? part.name : "tool"
        const summary = inputSummary(state.input)
        raw.push({
          text: `  ${statusIcon(state.status)} ${name}${summary ? ` ${summary}` : ""}`,
          kind: "tool",
        })
      }
    }
  }

  if (raw.length === 0 && thinking) raw.push({ text: "  ⋯ thinking…", kind: "thinking" })

  const newest = assistants.at(-1)
  const streaming = !!newest && !newest.time?.completed
  if (streaming) raw.push({ text: "  ▍", kind: "cursor" })

  return { lines: raw, streaming }
}
