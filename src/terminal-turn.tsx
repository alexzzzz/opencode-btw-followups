import { createSignal, Show, type Accessor } from "solid-js"
import {
  BorderChars,
  type BoxRenderable,
  type MarkdownBlock,
  MarkdownRenderable,
  type MouseEvent,
  type RenderNodeContext,
  type SyntaxStyle,
} from "@opentui/core"
import type { Plugin } from "@opencode/plugin/tui"
import { RAIL } from "./rail.ts"
import {
  answerToken,
  emptyPointer,
  pointerAt,
  samePointer,
  type AnswerPointer,
  type AnswerToken,
  type PointerSurface,
} from "./pointer.ts"
import type { Failure } from "./state.ts"
import { BOLD, Clickable } from "./terminal-controls.tsx"

type Theme = Plugin.Context["theme"]

const DASH = "┈"

const MOVED_LABEL = " the session behind btw carried on "

const MODERN_MARKDOWN = "renderBlock" in MarkdownRenderable.prototype

export function Turn(props: {
  readonly question: string
  readonly answer?: () => string
  readonly streaming: () => boolean
  readonly waiting?: boolean
  readonly carriedOn?: () => boolean
  readonly anchor?: (element: BoxRenderable) => void
  readonly copy: (text: string) => void
  readonly selecting: () => boolean
  readonly copyable?: () => boolean
  readonly theme: Theme
  readonly syntax: SyntaxStyle
}) {
  const accent = () => props.theme.hue.interactive[200]
  const muted = () => props.theme.text.muted

  let blocks: MarkdownRenderable | undefined
  let answer: BoxRenderable | undefined
  const states = new Map<number, { token: AnswerToken; renderable: unknown }>()
  const [pointer, setPointer] = createSignal<AnswerPointer>(emptyPointer, { equals: samePointer })

  const surface = (): PointerSurface => ({ answer, markdown: blocks })
  const canCopy = () => props.copyable?.() ?? true

  const track = (event: MouseEvent) =>
    setPointer(pointerAt(event, surface(), props.selecting, canCopy))

  const rail = () => pointer().rail

  const click = (renderable: NonNullable<ReturnType<RenderNodeContext["defaultRender"]>>) => {
    renderable.onMouseUp = (event: MouseEvent) => {
      const result = pointerAt(event, surface(), props.selecting, canCopy)
      if (result.copy !== "") props.copy(result.copy)
    }
    return renderable
  }

  const clickableToken = (_token: unknown, context: RenderNodeContext) => {
    const renderable = context.defaultRender()
    return renderable ? click(renderable) : renderable
  }

  const clickableBlock = (block: MarkdownBlock, context: RenderNodeContext) => {
    const renderable = context.defaultRender()
    if (!renderable) return renderable
    states.set(block.index, { token: answerToken(block), renderable })
    return click(renderable)
  }

  const currentStates = () => {
    const current = new Set(blocks?.blocks.map((_block, index) => index))
    return [...states]
      .filter(([index]) => current.has(index))
      .sort(([left], [right]) => left - right)
      .map(([, state]) => state)
  }

  return (
    <box flexDirection="column" gap={1} flexShrink={0}>
      <box
        ref={(element) => {
          props.anchor?.(element)
        }}
        border={["left"]}
        borderColor={props.waiting ? muted() : accent()}
        customBorderChars={{ ...BorderChars.single, vertical: RAIL }}
        paddingLeft={1}
        paddingRight={2}
        flexShrink={0}
      >
        <text fg={props.waiting ? muted() : accent()} wrapMode="word" flexGrow={1}>
          {props.question}
        </text>
      </box>
      <Show when={props.answer}>
        <box flexDirection="column" gap={1} flexShrink={0}>
          <box
            ref={(element) => {
              answer = element
            }}
            flexDirection="row"
            flexShrink={0}
            paddingRight={2}
            onMouseMove={track}
            onMouseOut={track}
            onMouseScroll={() => setPointer(emptyPointer)}
          >
            <box width={1} flexShrink={0}>
              <text fg={muted()} wrapMode="none">{rail()}</text>
            </box>
            <box flexShrink={1} flexGrow={1} paddingLeft={1}>
              <markdown
                syntaxStyle={props.syntax}
                fg={props.theme.markdown.text}
                {...(MODERN_MARKDOWN
                  ? { renderBlock: clickableBlock }
                  : { renderNode: clickableToken, internalBlockMode: "top-level" }) as any}
                content={props.answer!()}
                conceal
                streaming={props.streaming()}
                tableOptions={{ style: "grid", cellPaddingX: 1 }}
                ref={(element) => {
                  blocks = element
                  if (MODERN_MARKDOWN) {
                    Object.defineProperty(element, "_blockStates", {
                      configurable: true,
                      get: currentStates,
                    })
                  }
                }}
              />
            </box>
          </box>
          <Show when={props.carriedOn?.()}>
            <box
              border={["top"]}
              borderColor={muted()}
              customBorderChars={{ ...BorderChars.single, horizontal: DASH, topLeft: DASH, topRight: DASH }}
              title={MOVED_LABEL}
              height={1}
              flexShrink={0}
            />
          </Show>
        </box>
      </Show>
    </box>
  )
}

export function ActiveTurn(props: {
  readonly question: () => string
  readonly spinner: () => string | undefined
  readonly thinking: () => string
  readonly copy: (text: string) => void
  readonly selecting: () => boolean
  readonly theme: Theme
  readonly syntax: SyntaxStyle
}) {
  const accent = () => props.theme.hue.interactive[200]

  return (
    <box flexDirection="column" gap={1} flexShrink={0}>
      <Turn
        question={props.question()}
        streaming={() => false}
        copy={props.copy}
        selecting={props.selecting}
        theme={props.theme}
        syntax={props.syntax}
      />
      <box flexDirection="row" gap={1} paddingLeft={2} flexShrink={0}>
        <text fg={accent()} wrapMode="none">
          {props.spinner()}
        </text>
        <text fg={props.theme.text.muted} wrapMode="none">
          {props.thinking()}
        </text>
      </box>
    </box>
  )
}

export function FailureNotice(props: {
  readonly failure: () => Failure | undefined
  readonly retryAvailable: () => boolean
  readonly onRetry: () => void
  readonly theme: Theme
}) {
  const error = () => props.theme.text.feedback.error.base
  const accent = () => props.theme.hue.interactive[200]

  return (
    <Show when={props.failure()}>
      {(failure: Accessor<Failure>) => (
        <box flexDirection="column" gap={1} flexShrink={0}>
          <Show when={failure().title}>
            <text fg={error()} attributes={BOLD} wrapMode="word">
              {failure().title}
            </text>
          </Show>
          <text fg={error()} wrapMode="word">
            {failure().message}
          </text>
          <Show when={failure().question}>
            <text fg={props.theme.text.muted} wrapMode="word">
              {`Asked: ${failure().question}`}
            </text>
          </Show>
          <Show when={props.retryAvailable()}>
            <Clickable
              base={accent()}
              muted={error()}
              label="retry question"
              onClick={props.onRetry}
              wrap={false}
            />
          </Show>
        </box>
      )}
    </Show>
  )
}
