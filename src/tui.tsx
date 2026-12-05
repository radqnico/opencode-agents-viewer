import { Plugin, usePlugin } from "@opencode/plugin/tui"
import { useTerminalDimensions } from "@opentui/solid"
import { For, Show, createEffect, createMemo, onCleanup } from "solid-js"
import { createStore } from "solid-js/store"
import {
  buildVision,
  elapsed,
  projectIDFor,
  readSettings,
  runningSubagents,
  type Session,
  type Settings,
} from "./vision"

function titleText(title: string | undefined): string {
  return title ? title.replace(/\s+/g, " ").trim() : "subagent"
}

function AgentCard(props: {
  session: Session
  settings: Settings
  messages: () => readonly unknown[]
  height: number
}) {
  const context = usePlugin()
  const theme = context.theme
  const vision = createMemo(() => {
    const fromFeed = props.messages()
    const messages = fromFeed.length > 0
      ? fromFeed
      : context.data.session.message.list(props.session.id)
    return buildVision(messages, props.settings)
  })
  const age = createMemo(() => {
    vision()
    return elapsed(props.session)
  })

  const open = () => {
    if (context.ui.tabs.enabled()) context.ui.tabs.focus(props.session.id)
    else context.ui.router.navigate({ type: "session", sessionID: props.session.id })
  }
  const pointer = (style: "pointer" | "default") => {
    context.renderer.setMousePointer(style)
    context.renderer.requestRender()
  }

  return (
    <box width="100%" flexDirection="column" height={props.height} flexShrink={0}>
      <box width="100%" flexDirection="row" gap={1} flexShrink={0}>
        <text
          fg={theme.text.feedback.info.base}
          selectable={false}
          onMouseUp={(event) => { if (event.button === 0) open() }}
          onMouseOver={() => pointer("pointer")}
          onMouseOut={() => pointer("default")}
        >
          ● {props.session.agent ?? "agent"} ↗
        </text>
        <text fg={theme.text.faint}>{age()}</text>
      </box>
      <Show when={props.settings.title}>
        <text width="100%" fg={theme.text.muted} wrapMode="word">
          {"  “"}{titleText(props.session.title)}{"”"}
        </text>
      </Show>
      <scrollbox width="100%" flexGrow={1} flexBasis={0} minHeight={0} stickyScroll={true} stickyStart="bottom">
        <text width="100%" fg={theme.text.base} wrapMode="word">
          {vision().lines.map((line) => line.text).join("\n")}
        </text>
      </scrollbox>
    </box>
  )
}

function SidebarVision(props: { sessionID?: string }) {
  const context = usePlugin()
  const settings = readSettings(context.options)
  const agents = createMemo(() => runningSubagents(context, projectIDFor(context, props.sessionID)))
  const dims = useTerminalDimensions()
  const stackHeight = createMemo(() => Math.max(6, dims().height - 18))
  const bandHeight = createMemo(() =>
    Math.max(5, Math.floor(stackHeight() / Math.max(1, agents().length))),
  )
  const [feed, setFeed] = createStore<Record<string, unknown[]>>({})
  let timer: ReturnType<typeof setInterval> | undefined

  // The TUI data store does not necessarily hold a background child's messages,
  // so read them from the server while the child is running.
  createEffect(() => {
    const ids = agents().map((session) => session.id)
    if (timer) clearInterval(timer)
    timer = undefined
    if (ids.length === 0) return

    const refresh = async () => {
      await Promise.all(ids.map(async (id) => {
        try {
          const response = await context.client.message.list({ sessionID: id, limit: 500, order: "asc" })
          setFeed(id, response.data)
        } catch {
          // The child may have been removed between ticks.
        }
      }))
    }
    void refresh()
    timer = setInterval(() => void refresh(), 600)
  })
  onCleanup(() => {
    if (timer) clearInterval(timer)
  })

  return (
    <box width="100%" flexDirection="column" flexShrink={0} paddingTop={1} paddingBottom={1}>
      <Show
        when={agents().length > 0}
        fallback={<text width="100%" fg={context.theme.text.faint}>{"  ⌁ no running subagents"}</text>}
      >
        <text width="100%" fg={context.theme.text.faint} wrapMode="word">
          {"  ⌁ LIVE SUBAGENTS · "}{agents().length}
        </text>
        <scrollbox width="100%" height={stackHeight()} flexShrink={0} stickyScroll={true} stickyStart="bottom">
          <For each={agents()}>
            {(session) => (
              <AgentCard
                session={session}
                settings={settings}
                messages={() => feed[session.id] ?? []}
                height={bandHeight()}
              />
            )}
          </For>
        </scrollbox>
      </Show>
    </box>
  )
}

function FooterBadge(props: { sessionID?: string; enabled: () => boolean }) {
  const context = usePlugin()
  const count = createMemo(() => runningSubagents(context, projectIDFor(context, props.sessionID)).length)
  return (
    <Show when={props.enabled() && count() > 0}>
      <text fg={context.theme.text.feedback.info.base}>{" ⌁"}{count()}</text>
    </Show>
  )
}

export default Plugin.define({
  id: "subagent.vision",
  setup(context) {
    const [visible, setVisible] = context.storage.memory("visible", { initial: { visible: true } })

    context.keymap.layer(() => ({
      commands: [
        {
          id: "subagent.vision.toggle",
          title: "Toggle live subagent vision",
          palette: true,
          slash: { name: "subagent-vision", aliases: ["subagents"] },
          run: () => setVisible((draft) => { draft.visible = !draft.visible }),
        },
      ],
    }))

    const sidebar = context.ui.slot({
      append: "sidebar.content",
      render: (input) => (
        <Show when={visible.visible}>
          <SidebarVision sessionID={input.sessionID} />
        </Show>
      ),
    })
    const footer = context.ui.slot({
      append: "prompt.footer.status",
      render: (input) => <FooterBadge sessionID={input.sessionID} enabled={() => visible.visible} />,
    })
    return () => {
      sidebar()
      footer()
    }
  },
})
