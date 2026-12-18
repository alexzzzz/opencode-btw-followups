import { hints, type Hint, type InteractionMode } from "./interaction.ts"

export const FOOTER_GAP = 3

export const FOOTER_PAD = 2

export type FooterRow = {
  readonly copy: string
  readonly hints: readonly Hint[]
  readonly right: string
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

export const countLabel = (answered: number, queued: number) => {
  if (answered === 0) return queued === 0 ? "" : `${queued} waiting`
  return queued === 0 ? `${answered} answered` : `${answered} answered, ${queued} waiting`
}

export const copyLabel = (answered: number) => (answered === 0 ? "nothing to copy" : "copy thread")

export const belowLabel = (newAnswers: number, rowsBelow: number, compact = false) => {
  if (newAnswers > 0) {
    if (compact) return `↓ ${newAnswers} new`
    return `↓ ${newAnswers} new ${plural(newAnswers, "answer", "answers")}, click to read`
  }
  return rowsBelow > 0 ? `↓ ${rowsBelow} below` : ""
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

const rowWidth = (copy: string, right: string, tier: readonly Hint[]) => {
  const parts = (copy ? 1 : 0) + (right ? 1 : 0) + (tier.length ? 1 : 0)
  return 2 * FOOTER_PAD + copy.length + right.length + hintWidth(tier) + FOOTER_GAP * parts
}

const hintRoom = (panelWidth: number, copy: string, right: string) => {
  const parts = (copy ? 1 : 0) + (right ? 1 : 0)
  return panelWidth - (2 * FOOTER_PAD + copy.length + right.length + FOOTER_GAP * (parts + 1))
}

export const footerRow = (
  mode: InteractionMode,
  panelWidth: number,
  copy: string,
  right: string,
  compactRight: string = right,
): FooterRow => {
  const tier = hints(mode, Math.max(0, hintRoom(panelWidth, copy, right)))
  if (rowWidth(copy, right, tier) <= panelWidth) return { copy, hints: tier, right }
  const compacted = { copy, hints: [] as readonly Hint[], right: compactRight }
  if (rowWidth(copy, compactRight, []) <= panelWidth) return compacted
  return { copy: "", hints: [], right: compactRight }
}
