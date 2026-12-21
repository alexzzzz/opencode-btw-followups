import { deepStrictEqual, ok } from "node:assert/strict"
import type { TextareaRenderable } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { render } from "@opentui/solid"
import { createComponent } from "solid-js"
import { Composer } from "../../src/terminal-composer.tsx"

const theme = {
  hue: { interactive: { 200: "#7dcfff" } },
  text: { base: "#ffffff", muted: "#808080" },
  markdown: { text: "#ffffff" },
} as unknown as Parameters<typeof Composer>[0]["theme"]

const setup = await createTestRenderer({ width: 60, height: 20 })
try {
  let field: TextareaRenderable | undefined
  const submitted: string[] = []
  await render(
    () =>
      createComponent(Composer, {
        theme,
        placeholder: () => "ask a side question",
        onReady: (element) => {
          field = element
        },
        onTyped: () => {},
        onSubmit: (question) => submitted.push(question),
      }),
    setup.renderer,
  )
  await setup.flush()
  ok(field)
  field.setText("  \t ")
  await setup.flush()
  field.submit()
  await setup.flush()
  deepStrictEqual(
    { text: field.plainText, submitted: [...submitted] },
    { text: "  \t ", submitted: ["  \t "] },
  )

  field.setText("what changed?")
  await setup.flush()
  field.submit()
  await setup.flush()
  deepStrictEqual(
    { text: field.plainText, submitted: [...submitted] },
    { text: "what changed?", submitted: ["  \t ", "what changed?"] },
  )
} finally {
  const cleanup = setup as unknown as { dispose?: () => Promise<void> }
  if (cleanup.dispose) await cleanup.dispose()
  else setup.renderer.destroy()
}
