import { hints, type Hint, type InteractionMode } from "./interaction.ts"

export const FOOTER_GAP = 3

export const FOOTER_PAD = 2

export type FooterRow = {
  readonly copy: string
  readonly hints: readonly Hint[]
  readonly right: string
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

const NARROW_NOTICE_WIDTH = 20 - 2 * FOOTER_PAD - FOOTER_GAP

const noticeWithin = (label: string, shorter: string) =>
  label.length <= NARROW_NOTICE_WIDTH ? label : shorter

export const countLabel = (answered: number, queued: number) => {
  if (answered === 0) return queued === 0 ? "" : `${queued} waiting`
  return queued === 0 ? `${answered} answered` : `${answered} answered, ${queued} waiting`
}

export const copyLabel = (answered: number) => (answered === 0 ? "nothing to copy" : "copy thread")

export const belowLabel = (newAnswers: number, rowsBelow: number, compact = false) => {
  if (newAnswers > 0) {
    if (compact) return noticeWithin(`↓ ${newAnswers} new`, `↓ ${newAnswers}`)
    return `↓ ${newAnswers} new ${plural(newAnswers, "answer", "answers")}, click to read`
  }
  if (rowsBelow <= 0) return ""
  const notice = `↓ ${rowsBelow} below`
  return compact ? noticeWithin(notice, `↓ ${rowsBelow}`) : notice
}

export const clearLabel = (answered: number, panelWidth: number) => {
  const long = `delete again to clear ${answered} ${plural(answered, "question", "questions")} · esc keeps them`
  if (panelWidth >= long.length + 2 * FOOTER_PAD) return long
  const short = `delete again to clear ${answered}`
  if (panelWidth >= short.length + 2 * FOOTER_PAD) return short
  return "delete again"
}

const hintWidth = (tier: readonly Hint[]) =>
  tier.reduce((width, [key, rest]) => width + key.length + rest.length, 0)

const labelsWidth = (copy: string, right: string) =>
  2 * FOOTER_PAD + copy.length + right.length + FOOTER_GAP * ((copy ? 1 : 0) + (right ? 1 : 0))

const rowWidth = (copy: string, right: string, tier: readonly Hint[]) =>
  labelsWidth(copy, right) + (tier.length ? FOOTER_GAP + hintWidth(tier) : 0)

const hintRoom = (panelWidth: number, copy: string, right: string) =>
  panelWidth - labelsWidth(copy, right) - FOOTER_GAP

const rowFits = (panelWidth: number, copy: string, right: string, tier: readonly Hint[]) =>
  rowWidth(copy, right, tier) <= panelWidth

export const footerRow = (
  mode: InteractionMode,
  panelWidth: number,
  copy: string,
  right: string,
  compactRight: string = right,
): FooterRow => {
  const tier = hints(mode, Math.max(0, hintRoom(panelWidth, copy, right)))
  if (rowFits(panelWidth, copy, right, tier)) return { copy, hints: tier, right }
  const compacted: FooterRow = { copy, hints: [], right: compactRight }
  if (rowFits(panelWidth, compacted.copy, compacted.right, compacted.hints)) return compacted
  const notice: FooterRow = { copy: "", hints: [], right: compactRight }
  if (rowFits(panelWidth, notice.copy, notice.right, notice.hints)) return notice
  return { copy: "", hints: [], right: "" }
}
