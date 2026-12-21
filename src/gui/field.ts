import type { DesktopField } from "../desktop-controller.ts"

const COPIED_PROPERTIES = [
  "font-style",
  "font-variant",
  "font-weight",
  "font-stretch",
  "font-size",
  "line-height",
  "font-family",
  "text-align",
  "text-transform",
  "text-indent",
  "letter-spacing",
  "word-spacing",
  "tab-size",
  "overflow-wrap",
  "word-break",
] as const

type Mirror = {
  readonly element: HTMLDivElement
  readonly marker: HTMLSpanElement
}

let mirror: Mirror | undefined

const createMirror = (): Mirror => {
  const element = document.createElement("div")
  element.style.position = "absolute"
  element.style.visibility = "hidden"
  element.style.top = "0"
  element.style.left = "-9999px"
  element.style.height = "auto"
  element.style.boxSizing = "content-box"
  element.style.padding = "0"
  element.style.border = "0"
  element.style.whiteSpace = "pre-wrap"
  element.style.overflowWrap = "break-word"
  element.style.pointerEvents = "none"
  element.setAttribute("aria-hidden", "true")
  const marker = document.createElement("span")
  marker.textContent = "\u200b"
  return { element, marker }
}

const ensureMirror = (): Mirror => {
  if (!mirror) {
    mirror = createMirror()
    document.body.appendChild(mirror.element)
  }
  return mirror
}

const syncMirror = (textarea: HTMLTextAreaElement, active: Mirror) => {
  const style = getComputedStyle(textarea)
  for (const property of COPIED_PROPERTIES) {
    active.element.style.setProperty(property, style.getPropertyValue(property))
  }
  active.element.style.whiteSpace = "pre-wrap"
  const paddingLeft = Number.parseFloat(style.paddingLeft) || 0
  const paddingRight = Number.parseFloat(style.paddingRight) || 0
  const width = Math.max(0, textarea.clientWidth - paddingLeft - paddingRight)
  active.element.style.width = `${width}px`
}

const lineHeight = (textarea: HTMLTextAreaElement) => {
  const style = getComputedStyle(textarea)
  const value = Number.parseFloat(style.lineHeight)
  if (Number.isFinite(value) && value > 0) return value
  const fontSize = Number.parseFloat(style.fontSize)
  return Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.2 : 1
}

const rowTop = (textarea: HTMLTextAreaElement, offset: number) => {
  const active = ensureMirror()
  syncMirror(textarea, active)
  const limit = Math.max(0, Math.min(offset, textarea.value.length))
  active.element.textContent = textarea.value.slice(0, limit)
  active.element.appendChild(active.marker)
  return active.marker.offsetTop
}

const firstVisualRow = (textarea: HTMLTextAreaElement, offset: number) => {
  const top = rowTop(textarea, offset)
  const first = rowTop(textarea, 0)
  return top <= first + lineHeight(textarea) / 2
}

const lastVisualRow = (textarea: HTMLTextAreaElement, offset: number) => {
  const top = rowTop(textarea, offset)
  const last = rowTop(textarea, textarea.value.length)
  return top >= last - lineHeight(textarea) / 2
}

export const desktopField = (element: HTMLTextAreaElement): DesktopField => ({
  get value() {
    return element.value
  },
  set value(next: string) {
    element.value = next
  },
  get selectionStart() {
    return element.selectionStart
  },
  get selectionEnd() {
    return element.selectionEnd
  },
  focus() {
    element.focus()
  },
  setSelectionRange(start: number, end: number) {
    element.setSelectionRange(start, end)
  },
  isFirstVisualRow(offset: number) {
    return firstVisualRow(element, offset)
  },
  isLastVisualRow(offset: number) {
    return lastVisualRow(element, offset)
  },
})
