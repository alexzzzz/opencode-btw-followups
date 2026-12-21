import { type Accessor, createEffect, For, Show } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import type { DesktopField } from "../desktop-controller.ts"
import { QUICK_PROMPTS, quickRowScroll } from "../quick.ts"
import { gapBelow, type Failure, type SideState } from "../state.ts"
import { desktopField } from "./field.ts"

export function TurnView(props: {
  readonly ctx: Context
  readonly question: string
  readonly answer?: () => string
  readonly waiting?: boolean
  readonly carriedOn?: () => boolean
  readonly anchor?: (element: HTMLDivElement) => void
}) {
  const ctx = props.ctx

  return (
    <div class="btw-turn">
      <div
        class="btw-question"
        classList={{ "btw-question-waiting": props.waiting === true }}
        ref={(element) => {
          props.anchor?.(element)
        }}
      >
        {props.question}
      </div>
      <Show when={props.answer}>
        <div class="btw-answer">
          <ctx.ui.Markdown text={props.answer!()} class="btw-markdown" />
        </div>
        <Show when={props.carriedOn?.()}>
          <div class="btw-gap" role="separator">
            the session behind btw carried on
          </div>
        </Show>
      </Show>
    </div>
  )
}

export function TranscriptView(props: {
  readonly ctx: Context
  readonly state: () => SideState
  readonly sessionMoved: () => boolean
  readonly answerText: (index: number) => string
  readonly turnCount: () => number
  readonly thinkingText: () => string
  readonly retryAvailable: () => boolean
  readonly retryFailed: () => void
  readonly attachScroller: (element: HTMLDivElement) => void
  readonly onScroll: () => void
  readonly attachHeld: (element: HTMLDivElement) => void
}) {
  const ctx = props.ctx

  return (
    <div
      class="btw-transcript"
      ref={(element) => {
        props.attachScroller(element)
      }}
      onScroll={props.onScroll}
    >
      <div class="btw-transcript-inner">
        <For each={props.state().turns}>
          {(item, index) => (
            <TurnView
              ctx={ctx}
              question={item.turn.question}
              answer={() => props.answerText(index())}
              carriedOn={() =>
                gapBelow(props.state().turns, index(), props.sessionMoved())
              }
              anchor={(element) => {
                if (index() === props.turnCount() - 1) props.attachHeld(element)
              }}
            />
          )}
        </For>

        <Show when={props.state().active}>
          {(active: Accessor<string>) => (
            <div class="btw-turn">
              <TurnView ctx={ctx} question={active()} />
              <div class="btw-thinking">
                <ctx.ui.Loader size="small" />
                <span>{props.thinkingText()}</span>
              </div>
            </div>
          )}
        </Show>

        <For each={props.state().pending}>
          {(question) => <TurnView ctx={ctx} question={question} waiting />}
        </For>

        <Show when={props.state().failure}>
          {(failure: Accessor<Failure>) => (
            <div class="btw-failure">
              <Show when={failure().title}>
                <span class="btw-error btw-bold">{failure().title}</span>
              </Show>
              <span class="btw-error">{failure().message}</span>
              <Show when={failure().question}>
                <span class="btw-muted">{`Asked: ${failure().question}`}</span>
              </Show>
              <Show when={props.retryAvailable()}>
                <ctx.ui.Button
                  variant="neutral"
                  size="small"
                  icon="outline-rotate-clockwise"
                  onClick={() => {
                    props.retryFailed()
                  }}
                >
                  Retry question
                </ctx.ui.Button>
              </Show>
            </div>
          )}
        </Show>
      </div>
    </div>
  )
}

export function HeaderView(props: {
  readonly ctx: Context
  readonly countText: () => string
  readonly marker: () => string
  readonly reasoningText: () => string
  readonly canToggleReasoning: () => boolean
  readonly onToggleList: () => void
  readonly onReasoning: () => void
}) {
  const ctx = props.ctx

  return (
    <header class="btw-header">
      <span class="btw-title">btw</span>
      <Show when={props.countText()}>
        <span class="btw-muted">{props.countText()}</span>
      </Show>
      <span class="btw-spacer" />
      <ctx.ui.Button variant="ghost-muted" size="small" onClick={props.onToggleList}>
        {props.marker()}
      </ctx.ui.Button>
      <ctx.ui.Button
        variant="ghost-muted"
        size="small"
        class="btw-reasoning"
        disabled={!props.canToggleReasoning()}
        onClick={props.onReasoning}
      >
        {props.reasoningText()}
      </ctx.ui.Button>
    </header>
  )
}

export function QuickListView(props: {
  readonly chosen: () => number
  readonly setChosen: (index: number) => void
  readonly askQuick: (prompt: string) => void
}) {
  let list: HTMLDivElement | undefined
  const rows: Array<HTMLButtonElement | undefined> = []

  createEffect(() => {
    const index = props.chosen()
    const container = list
    const row = rows[index]
    if (!container || !row) return
    const target = quickRowScroll(
      { scrollTop: container.scrollTop, clientHeight: container.clientHeight },
      { top: row.offsetTop, height: row.offsetHeight },
    )
    if (target !== container.scrollTop) container.scrollTop = target
  })

  return (
    <div
      class="btw-quick"
      role="listbox"
      aria-label="Quick prompts"
      ref={(element) => {
        list = element
      }}
    >
      <For each={QUICK_PROMPTS}>
        {(prompt, index) => (
          <button
            type="button"
            class="btw-quick-row"
            classList={{ "btw-quick-picked": props.chosen() === index() }}
            role="option"
            aria-selected={props.chosen() === index()}
            ref={(element) => {
              rows[index()] = element
            }}
            onMouseEnter={() => props.setChosen(index())}
            onClick={() => {
              props.askQuick(prompt)
            }}
          >
            <span class="btw-quick-number">{`${index() + 1}.`}</span>
            <span>{prompt}</span>
          </button>
        )}
      </For>
    </div>
  )
}

export function ComposerView(props: {
  readonly ctx: Context
  readonly placeholder: () => string
  readonly typed: () => boolean
  readonly attachField: (element: DesktopField | undefined) => void
  readonly onInput: () => void
  readonly onFieldKeyDown: (event: KeyboardEvent) => void
  readonly submit: () => void
}) {
  const ctx = props.ctx

  return (
    <div class="btw-composer">
      <textarea
        ref={(element) => {
          props.attachField(element ? desktopField(element) : undefined)
        }}
        rows={2}
        aria-label="Side question"
        placeholder={props.placeholder()}
        onInput={props.onInput}
        onKeyDown={props.onFieldKeyDown}
      />
      <div class="btw-composer-bar">
        <span class="btw-hint">Enter sends · Shift+Enter adds a line</span>
        <ctx.ui.Button
          variant="submit"
          size="small"
          icon="arrow-up"
          disabled={!props.typed()}
          onClick={props.submit}
        >
          Send
        </ctx.ui.Button>
      </div>
    </div>
  )
}

export function FooterView(props: {
  readonly ctx: Context
  readonly turnCount: () => number
  readonly copyText: () => string
  readonly copyThread: () => void
  readonly canClear: () => boolean
  readonly armed: () => boolean
  readonly clearWarning: () => string
  readonly clearClick: () => void
  readonly notice: () => string
  readonly accentNotice: () => boolean
  readonly scrollToEnd: () => void
}) {
  const ctx = props.ctx

  return (
    <div class="btw-footer">
      <Show when={props.turnCount() > 0}>
        <ctx.ui.Button
          variant="ghost-muted"
          size="small"
          icon="copy"
          onClick={props.copyThread}
        >
          {props.copyText()}
        </ctx.ui.Button>
      </Show>
      <Show when={props.canClear()}>
        <ctx.ui.Button
          variant={props.armed() ? "danger" : "ghost-muted"}
          size="small"
          icon="trash"
          onClick={props.clearClick}
        >
          {props.armed() ? props.clearWarning() : "clear thread"}
        </ctx.ui.Button>
      </Show>
      <Show when={props.notice()}>
        <ctx.ui.Button
          variant="ghost"
          size="small"
          class={props.accentNotice() ? "btw-accent btw-footer-right" : "btw-footer-right"}
          onClick={props.scrollToEnd}
        >
          {props.notice()}
        </ctx.ui.Button>
      </Show>
    </div>
  )
}
