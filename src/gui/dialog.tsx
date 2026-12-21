import { createEffect, createMemo, onCleanup, onMount, Show } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import { createDesktopDialogController } from "../desktop-controller.ts"
import { type ReasoningState } from "../reasoning.ts"
import { movedSinceLast, type Reading, type SideState } from "../state.ts"
import { createQuickListScroll } from "./quick-scroll.ts"
import {
  ComposerView,
  FooterView,
  HeaderView,
  QuickListView,
  TranscriptView,
} from "./view.tsx"

export type ThreadDialogProps = {
  readonly ctx: Context
  readonly sessionID: string
  readonly state: () => SideState
  readonly spoken: () => number
  readonly selecting: () => boolean
  readonly modelName: () => string | undefined
  readonly reasoning: () => ReasoningState
  readonly canToggleReasoning: () => boolean
  readonly onReasoning: () => void
  readonly ask: (question: string) => void
  readonly retry: () => void
  readonly clear: () => void
  readonly copy: () => void
  readonly close: () => void
  readonly onClosed: (draft: string, place: Reading | undefined) => void
}

export function ThreadDialog(props: ThreadDialogProps) {
  const ctx = props.ctx
  const controller = createDesktopDialogController({
    sessionID: props.sessionID,
    state: () => props.state(),
    selecting: props.selecting,
    modelName: () => props.modelName(),
    reasoning: () => props.reasoning(),
    ask: (question) => props.ask(question),
    retry: () => props.retry(),
    clear: () => props.clear(),
    copy: () => props.copy(),
    close: () => props.close(),
    onClosed: (draft, place) => props.onClosed(draft, place),
  })
  const sessionMoved = createMemo(() => movedSinceLast(props.state().turns, props.spoken()))
  const quickScroll = createQuickListScroll()

  createEffect(() => {
    props.state()
    controller.scheduleFrame()
  })

  createEffect(() => {
    if (!controller.listed()) return
    quickScroll.reveal(controller.chosen())
  })

  controller.trackAnswerCount(() => props.state().turns.length)

  createEffect(() => {
    if (!controller.listed()) return
    const handler = (event: KeyboardEvent) => controller.onListKeyDown(event)
    window.addEventListener("keydown", handler, true)
    onCleanup(() => window.removeEventListener("keydown", handler, true))
  })

  onMount(() => {
    controller.mount()
  })

  onCleanup(() => {
    controller.dispose()
  })

  return (
    <ctx.ui.Dialog title="btw" description="Side questions stay out of the conversation." size="x-large">
      <div class="btw-root" onKeyDown={controller.onRootKeyDown} onKeyUp={controller.onRootKeyUp}>
        <HeaderView
          ctx={ctx}
          countText={controller.countText}
          marker={controller.marker}
          reasoningText={controller.reasoningText}
          canToggleReasoning={props.canToggleReasoning}
          onToggleList={controller.toggleList}
          onReasoning={props.onReasoning}
        />

        <div class="btw-body">
          <Show when={controller.listed()}>
            <QuickListView
              chosen={controller.chosen}
              setChosen={controller.setChosen}
              askQuick={controller.askQuick}
              attachList={quickScroll.attachList}
              attachRow={quickScroll.attachRow}
            />
          </Show>

          <TranscriptView
            ctx={ctx}
            state={props.state}
            sessionMoved={sessionMoved}
            answerText={controller.answerText}
            turnCount={controller.turnCount}
            thinkingText={controller.thinkingText}
            retryAvailable={controller.retryAvailable}
            retryFailed={controller.retryFailed}
            attachScroller={controller.attachScroller}
            onScroll={controller.onScroll}
            attachHeld={controller.attachHeld}
          />
        </div>

        <ComposerView
          ctx={ctx}
          placeholder={controller.placeholder}
          typed={controller.typed}
          attachField={controller.attachField}
          onInput={controller.onInput}
          onFieldKeyDown={controller.onFieldKeyDown}
          submit={controller.submit}
        />

        <FooterView
          ctx={ctx}
          turnCount={controller.turnCount}
          copyText={controller.copyText}
          copyThread={controller.copyThread}
          canClear={controller.canClear}
          armed={controller.armed}
          clearWarning={controller.clearWarning}
          clearClick={controller.clearClick}
          notice={controller.notice}
          accentNotice={() => controller.view().newAnswers > 0}
          scrollToEnd={controller.scrollToEnd}
        />
      </div>
    </ctx.ui.Dialog>
  )
}
