import { For } from "solid-js"
import type { Plugin } from "@opencode/plugin/tui"
import {
  CLOSE_LABEL,
  HEADER_GAP,
  HEADER_PAD,
  HEADER_TITLE,
  type HeaderRow,
} from "./header.ts"
import { BOLD, Clickable } from "./terminal-controls.tsx"

type Theme = Plugin.Context["theme"]

export function WindowHeader(props: {
  readonly theme: Theme
  readonly row: () => HeaderRow
  readonly onToggle: () => void
  readonly onReasoning: () => void
  readonly onClose: () => void
}) {
  const muted = () => props.theme.text.muted
  const row = () => props.row()

  return (
    <box
      flexDirection="row"
      gap={HEADER_GAP}
      paddingLeft={HEADER_PAD}
      paddingRight={HEADER_PAD}
      flexShrink={0}
    >
      <text fg={props.theme.text.base} attributes={BOLD} wrapMode="none">{HEADER_TITLE}</text>
      <For each={row().cells}>
        {(cell) => {
          if (cell === "spacer") return <text fg={muted()} flexGrow={1} />
          if (cell === "count") return <text fg={muted()} wrapMode="none">{row().count}</text>
          if (cell === "above") return <text fg={muted()} wrapMode="none">{row().above}</text>
          if (cell === "reasoning")
            return (
              <Clickable
                base={props.theme.text.base}
                muted={muted()}
                label={row().reasoning}
                onClick={props.onReasoning}
                wrap={false}
              />
            )
          if (cell === "close")
            return (
              <text fg={muted()} onMouseUp={props.onClose} wrapMode="none">{CLOSE_LABEL}</text>
            )
          return (
            <Clickable
              base={props.theme.text.base}
              muted={muted()}
              label={row().marker}
              onClick={props.onToggle}
              wrap={false}
            />
          )
        }}
      </For>
    </box>
  )
}
