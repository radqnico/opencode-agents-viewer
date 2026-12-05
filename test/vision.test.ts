import assert from "node:assert/strict"
import test from "node:test"

import type { Context } from "@opencode/plugin/tui/context"

import { buildVision, inputSummary, projectIDFor, readSettings, runningSubagents } from "../src/vision.ts"

const settings = readSettings({})

test("readSettings defaults", () => {
  assert.deepEqual(readSettings(undefined), {
    tools: true,
    reasoning: true,
    title: true,
  })
  assert.deepEqual(readSettings({ tools: false, reasoning: false }), {
    tools: false,
    reasoning: false,
    title: true,
  })
})

test("buildVision keeps the full history and a streaming cursor", () => {
  const vision = buildVision([
    { type: "idle", outcome: "succeeded" },
    {
      type: "assistant",
      time: { created: 1 },
      content: [
        { type: "text", text: "first\nsecond" },
        { type: "tool", name: "bash", state: { status: "running", input: { command: "npm test" } } },
        { type: "text", text: "third\nfourth" },
      ],
    },
  ], settings)

  assert.equal(vision.streaming, true)
  assert.deepEqual(vision.lines.map((line) => line.text), [
    "  first",
    "  second",
    "  ◐ bash npm test",
    "  third",
    "  fourth",
    "  ▍",
  ])
})

test("buildVision compacts tools and marks completion", () => {
  const vision = buildVision([
    {
      type: "assistant",
      time: { created: 1, completed: 2 },
      content: [
        { type: "tool", name: "edit", state: { status: "completed", input: { filePath: "/tmp/a.ts" } } },
        { type: "tool", name: "read", state: { status: "error", input: { path: "/tmp/b.ts" } } },
      ],
    },
  ], settings)

  assert.equal(vision.streaming, false)
  assert.deepEqual(vision.lines.map((line) => line.text), [
    "  ✓ edit /tmp/a.ts",
    "  ✗ read /tmp/b.ts",
  ])
})

test("buildVision shows all reasoning lines and falls back while empty", () => {
  const withText = buildVision([
    { type: "assistant", time: { created: 1 }, content: [{ type: "reasoning", text: "one\ntwo" }] },
  ], settings)
  assert.deepEqual(withText.lines.map((line) => line.text), ["  ◇ one", "  ◇ two", "  ▍"])

  const empty = buildVision([
    { type: "assistant", time: { created: 1 }, content: [{ type: "reasoning", text: "" }] },
  ], settings)
  assert.deepEqual(empty.lines.map((line) => line.text), ["  ⋯ thinking…", "  ▍"])
})

test("inputSummary prefers known keys and flattens values", () => {
  assert.equal(inputSummary({ command: "git\n  status" }), "git status")
  assert.equal(inputSummary({ note: "fallback" }), "fallback")
  assert.equal(inputSummary("raw input"), "raw input")
  assert.equal(inputSummary(null), "")
})

test("buildVision accumulates history across thinking steps", () => {
  const vision = buildVision([
    {
      type: "assistant",
      time: { created: 2 },
      content: [{ type: "text", text: "second step" }],
    },
    {
      type: "assistant",
      time: { created: 1, completed: 1 },
      content: [{ type: "reasoning", text: "first thought" }, { type: "text", text: "first step" }],
    },
  ], settings)

  assert.deepEqual(vision.lines.map((line) => line.text), [
    "  ◇ first thought",
    "  first step",
    "  second step",
    "  ▍",
  ])
})

test("only running children of the active project are listed", () => {
  const sessions = [
    { id: "root", projectID: "p1", location: { directory: "/work" }, time: { created: 1 } },
    { id: "child1", parentID: "root", projectID: "p1", time: { created: 2 } },
    { id: "child2", parentID: "root", projectID: "p2", time: { created: 3 } },
    { id: "child3", parentID: "root", projectID: "p1", time: { created: 4 } },
  ]
  const context = {
    data: {
      session: {
        list: () => sessions,
        get: (id: string) => sessions.find((session) => session.id === id),
        status: (id: string) => (id === "child1" || id === "child3" ? "running" : "idle"),
      },
      location: { default: () => ({ directory: "/work" }) },
    },
  } as unknown as Context

  assert.equal(projectIDFor(context, "root"), "p1")
  assert.equal(projectIDFor(context, undefined), "p1")
  assert.deepEqual(runningSubagents(context, projectIDFor(context, "root")).map((s) => s.id), [
    "child1",
    "child3",
  ])
  assert.deepEqual(runningSubagents(context, undefined), [])
})
