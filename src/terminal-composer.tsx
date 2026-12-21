import { BorderChars, type TextareaRenderable } from "@opentui/core"
import type { Plugin } from "@opencode/plugin/tui"
import { COMPOSER_ROWS } from "./layout.ts"
import { RAIL } from "./rail.ts"

type Theme = Plugin.Context["theme"]

export function Composer(props: {
  readonly theme: Theme
  readonly placeholder: () => string
  readonly onReady: (field: TextareaRenderable) => void
  readonly onTyped: () => void
  readonly onSubmit: (question: string) => void
}) {
  let field: TextareaRenderable | undefined

  const submit = () => {
    if (!field) return
    const question = field.plainText
    field.setText("")
    props.onSubmit(question)
  }

  return (
    <box
      border={["left"]}
      borderColor={props.theme.hue.interactive[200]}
      customBorderChars={{ ...BorderChars.single, vertical: RAIL }}
      marginLeft={2}
      paddingLeft={1}
      paddingRight={2}
      flexShrink={0}
    >
      <textarea
        ref={(element) => {
          field = element
          props.onReady(element)
        }}
        focused
        width="100%"
        minHeight={1}
        maxHeight={COMPOSER_ROWS}
        wrapMode="word"
        placeholder={props.placeholder()}
        placeholderColor={props.theme.text.muted}
        textColor={props.theme.text.base}
        focusedTextColor={props.theme.text.base}
        onContentChange={props.onTyped}
        onSubmit={submit}
      />
    </box>
  )
}
