import { createSignal } from "solid-js"
import { createTextAttributes, type ColorInput } from "@opentui/core"

export const BOLD = createTextAttributes({ bold: true })

export function Clickable(props: {
  readonly base: ColorInput
  readonly muted: ColorInput
  readonly label: string
  readonly onClick: () => void
  readonly wrap: boolean
}) {
  const [hovered, setHovered] = createSignal(false)

  return (
    <text
      fg={hovered() ? props.base : props.muted}
      wrapMode={props.wrap ? "word" : "none"}
      onMouseOver={() => setHovered(true)}
      onMouseOut={() => setHovered(false)}
      onMouseUp={props.onClick}
    >
      {props.label}
    </text>
  )
}
