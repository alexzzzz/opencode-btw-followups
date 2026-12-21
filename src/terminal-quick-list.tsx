import { createEffect, For } from "solid-js"
import type { ScrollBoxRenderable } from "@opentui/core"
import type { Plugin } from "@opencode/plugin/tui"
import { QUICK_PROMPTS, quickChoiceScroll, type QuickCardGeometry } from "./quick.ts"

type Theme = Plugin.Context["theme"]

function QuickRows(props: {
  readonly theme: Theme
  readonly chosen: number
  readonly onChoose: (index: number) => void
  readonly onAsk: (prompt: string) => void
}) {
  const accent = () => props.theme.hue.interactive[200]
  const faint = () => props.theme.text.faint
  const base = () => props.theme.text.base
  const muted = () => props.theme.text.muted

  return (
    <For each={QUICK_PROMPTS}>
      {(prompt, index) => {
        const picked = () => props.chosen === index()
        return (
          <box
            flexDirection="row"
            gap={1}
            flexShrink={0}
            onMouseOver={() => props.onChoose(index())}
            onMouseUp={() => props.onAsk(prompt)}
          >
            <text fg={picked() ? accent() : faint()} wrapMode="none">{`${index() + 1}.`}</text>
            <text fg={picked() ? base() : muted()} wrapMode="word">{prompt}</text>
          </box>
        )
      }}
    </For>
  )
}

export function QuickList(props: {
  readonly theme: Theme
  readonly geometry: QuickCardGeometry
  readonly chosen: number
  readonly onChoose: (index: number) => void
  readonly onAsk: (prompt: string) => void
}) {
  let list: ScrollBoxRenderable | undefined

  createEffect(() => {
    props.chosen
    props.geometry
    queueMicrotask(() => {
      if (!list || list.isDestroyed) return
      list.scrollTo(quickChoiceScroll(props.geometry, props.chosen, list.scrollTop))
    })
  })

  return (
    <box position="absolute" left={0} top={1} width="100%" zIndex={1} alignItems="center">
      <scrollbox
        ref={(element) => {
          list = element
        }}
        width={props.geometry.width}
        height={props.geometry.viewport}
        maxHeight={props.geometry.viewport}
        scrollbarOptions={{ visible: false }}
        contentOptions={{ minHeight: 0 }}
        backgroundColor={props.theme.surface("dialog").background.raised.high}
      >
        <box
          flexDirection="column"
          paddingLeft={2}
          paddingRight={2}
          paddingTop={props.geometry.dress === "padded" ? 1 : 0}
          paddingBottom={props.geometry.dress === "padded" ? 1 : 0}
        >
          <QuickRows
            theme={props.theme}
            chosen={props.chosen}
            onChoose={props.onChoose}
            onAsk={props.onAsk}
          />
        </box>
      </scrollbox>
    </box>
  )
}
