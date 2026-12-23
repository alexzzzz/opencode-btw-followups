import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js"
import {
  type BoxRenderable,
  type ColorInput,
  type SyntaxStyle,
} from "@opentui/core"
import { usePlugin } from "@opencode/plugin/tui"
import { selectionActive } from "./dialog.ts"
import { windowFits } from "./layout.ts"
import type { ReasoningState } from "./reasoning.ts"
import { sessionModelName } from "./session-model.ts"
import { gapBelow, type Reading, type SideState } from "./state.ts"
import { createTerminalDialogController } from "./terminal-controller.ts"
import { Composer } from "./terminal-composer.tsx"
import { Footer } from "./terminal-footer.tsx"
import { WindowHeader } from "./terminal-header.tsx"
import { QuickList } from "./terminal-quick-list.tsx"
import { ActiveTurn, FailureNotice, Turn } from "./terminal-turn.tsx"

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const

const FRAME_MS = 90

function useSpinnerFrame(running: () => boolean = () => true) {
  const [frame, setFrame] = createSignal(0)

  createEffect(() => {
    if (!running()) return
    setFrame(0)
    const timer = setInterval(() => setFrame((n) => (n + 1) % FRAMES.length), FRAME_MS)
    onCleanup(() => clearInterval(timer))
  })

  return frame
}

export function Badge(props: {
  readonly accent: ColorInput
  readonly base: ColorInput
  readonly open: () => void
}) {
  const frame = useSpinnerFrame()
  const [hovered, setHovered] = createSignal(false)
  const colour = () => (hovered() ? props.base : props.accent)

  return (
    <box
      flexDirection="row"
      flexShrink={0}
      onMouseOver={() => setHovered(true)}
      onMouseOut={() => setHovered(false)}
      onMouseUp={props.open}
    >
      <text fg={colour()}>{FRAMES[frame()]}</text>
      <text fg={colour()}>btw</text>
    </box>
  )
}

export function ThreadDialog(props: {
  readonly sessionID: string
  readonly state: () => SideState
  readonly syntax: SyntaxStyle
  readonly rows: () => number
  readonly reasoning: () => ReasoningState
  readonly onReasoning: () => void
  readonly sessionMoved: () => boolean
  readonly remember: (draft: string, place: Reading | undefined) => void
  readonly ask: (question: string) => void
  readonly retry: () => void
  readonly clear: () => void
  readonly close: () => void
  readonly copy: () => void
  readonly copyBlock: (text: string) => void
}) {
  const context = usePlugin()
  const theme = context.theme

  const selecting = () => {
    const selection = context.renderer.getSelection()
    return selectionActive(
      selection?.isDragging ?? false,
      selection?.getSelectedText() ?? "",
    )
  }

  const controller = createTerminalDialogController({
    sessionID: props.sessionID,
    state: () => props.state(),
    rows: () => props.rows(),
    reasoning: () => props.reasoning(),
    modelName: () => sessionModelName(context.data, props.sessionID),
    selecting,
    ask: (question) => props.ask(question),
    retry: () => props.retry(),
    clear: () => props.clear(),
    close: () => props.close(),
    copy: () => props.copy(),
    remember: (draft, place) => props.remember(draft, place),
  })

  const sessionMoved = createMemo(() => props.sessionMoved())
  const frame = useSpinnerFrame(() => Boolean(props.state().active))

  context.keymap.layer(() => controller.layer())

  let panel: BoxRenderable | undefined

  createEffect(() => {
    if (controller.disposing()) return
    if (!windowFits(props.rows(), controller.composerRows())) props.close()
  })

  onMount(() => {
    context.renderer.on("frame", controller.frameHold)
    context.renderer.on("frame", controller.frameTyped)
    context.renderer.keyInput.on("keyrelease", controller.onRelease)
    controller.mount()
  })

  controller.trackAnswerCount(() => props.state().turns.length)

  onCleanup(() => {
    context.renderer.off("frame", controller.frameHold)
    context.renderer.off("frame", controller.frameTyped)
    context.renderer.keyInput.off("keyrelease", controller.onRelease)
    controller.dispose()
  })

  return (
    <box
      ref={(element) => {
        panel = element
        controller.setWidth(element.width)
      }}
      onSizeChange={() => {
        if (controller.disposing()) return
        controller.setWidth(panel?.width ?? 0)
      }}
      flexDirection="column"
      gap={1}
      paddingBottom={1}
      overflow="hidden"
      backgroundColor={theme.surface("dialog").background.base}
    >
      <WindowHeader
        theme={theme}
        row={controller.header}
        onToggle={controller.toggleList}
        onReasoning={props.onReasoning}
        onClose={props.close}
      />

      <Show when={controller.listed()}>
        <QuickList
          theme={theme}
          geometry={controller.card()}
          chosen={controller.chosen()}
          onChoose={controller.setChosen}
          onAsk={(prompt) => {
            controller.askQuick(prompt)
          }}
        />
      </Show>

      <scrollbox
        ref={(element) => {
          controller.attachScroller(element)
        }}
        maxHeight={controller.heights().maxHeight}
        minHeight={controller.heights().minHeight}
        stickyScroll
        stickyStart="bottom"
        contentOptions={{ minHeight: 0 }}
        scrollbarOptions={{ visible: false }}
        onMouseScroll={() => queueMicrotask(controller.onScroll)}
      >
        <box flexDirection="column" gap={1} paddingLeft={2} paddingRight={2}>
          <For each={props.state().turns}>
            {(item, index) => {
              const streaming = () => controller.answerStreaming(index())
              return (
                <Turn
                  question={item.turn.question}
                  answer={() => controller.answerText(index())}
                  carriedOn={() => gapBelow(props.state().turns, index(), sessionMoved())}
                  anchor={(element) => {
                    if (index() === controller.turnCount() - 1) controller.attachHeld(element)
                  }}
                  copy={props.copyBlock}
                  selecting={selecting}
                  copyable={() => !streaming()}
                  streaming={streaming}
                  theme={theme}
                  syntax={props.syntax}
                />
              )
            }}
          </For>

          <Show when={controller.activeQuestion()}>
            <ActiveTurn
              question={controller.activeQuestion}
              spinner={() => FRAMES[frame()]}
              thinking={controller.thinkingText}
              copy={props.copyBlock}
              selecting={selecting}
              theme={theme}
              syntax={props.syntax}
            />
          </Show>

          <For each={props.state().pending}>
            {(question) => (
              <Turn
                question={question}
                waiting
                streaming={() => false}
                copy={props.copyBlock}
                selecting={selecting}
                theme={theme}
                syntax={props.syntax}
              />
            )}
          </For>

          <FailureNotice
            failure={() => props.state().failure}
            retryAvailable={controller.retryAvailable}
            onRetry={() => {
              controller.retryFailed()
            }}
            theme={theme}
          />
        </box>
      </scrollbox>

      <Composer
        theme={theme}
        placeholder={controller.placeholder}
        onReady={(element) => {
          controller.attachField(element)
        }}
        onTyped={controller.onTyped}
        onSubmit={controller.submit}
      />

      <Footer
        theme={theme}
        armed={controller.armed()}
        confirm={controller.confirmText}
        row={controller.footer}
        onCopy={controller.copyThread}
        highlight={() => controller.view().newAnswers > 0}
        onRight={controller.scrollToEnd}
      />
    </box>
  )
}
