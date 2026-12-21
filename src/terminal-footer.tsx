import { createMemo, For, Show } from "solid-js"
import type { Plugin } from "@opencode/plugin/tui"
import { FOOTER_GAP, FOOTER_PAD, type FooterRow } from "./footer.ts"

type Theme = Plugin.Context["theme"]

export function Footer(props: {
  readonly theme: Theme
  readonly armed: boolean
  readonly confirm: () => string
  readonly row: () => FooterRow
  readonly onCopy: () => void
  readonly highlight: () => boolean
  readonly onRight: () => void
}) {
  const muted = () => props.theme.text.muted
  const error = () => props.theme.text.feedback.error.base
  const row = createMemo(() => props.row())

  return (
    <box
      flexDirection="row"
      gap={FOOTER_GAP}
      paddingLeft={FOOTER_PAD}
      paddingRight={FOOTER_PAD}
      flexShrink={0}
    >
      <Show
        when={props.armed}
        fallback={
          <>
            <Show when={row().copy}>
              <text fg={muted()} onMouseUp={props.onCopy} wrapMode="none">
                {row().copy}
              </text>
            </Show>
            <Show when={row().hints.length > 0}>
              <box flexDirection="row" flexShrink={1} overflow="hidden">
                <For each={row().hints}>
                  {(hint) => (
                    <>
                      <text fg={props.theme.text.base} wrapMode="none">
                        {hint[0]}
                      </text>
                      <text fg={muted()} wrapMode="none">
                        {hint[1]}
                      </text>
                    </>
                  )}
                </For>
              </box>
            </Show>
            <text fg={muted()} flexGrow={1} />
            <Show when={row().right}>
              <text
                fg={props.highlight() ? props.theme.hue.interactive[200] : muted()}
                wrapMode="none"
                onMouseUp={props.onRight}
              >
                {row().right}
              </text>
            </Show>
          </>
        }
      >
        <text fg={error()} wrapMode="none">
          {props.confirm()}
        </text>
      </Show>
    </box>
  )
}
