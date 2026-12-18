export const HISTORY_LIMIT = 100

export type Browse = {
  readonly index: number | null
  readonly draft: string
  readonly recalledText: string
}

export type Recall = {
  readonly browse: Browse
  readonly text: string
  readonly cursor: number
}

export const NOT_BROWSING: Browse = Object.freeze({ index: null, draft: "", recalledText: "" })

export const remembered = (items: readonly string[], question: string): readonly string[] => {
  const asked = question.trim()
  if (!asked) return items
  if (items.at(-1) === asked) return items
  return [...items, asked].slice(-HISTORY_LIMIT)
}

export const draftOnClose = (browse: Browse, text: string): string => {
  if (browse.index === null) return text
  return browse.recalledText === text ? browse.draft : text
}

export const recalled = (
  items: readonly string[],
  browse: Browse,
  direction: -1 | 1,
  text: string,
  cursor: number,
): Recall | undefined => {
  if (items.length === 0) return undefined
  const at = Math.max(0, Math.min(cursor, text.length))
  if (direction === -1 ? at !== 0 : at !== text.length) return undefined
  if (browse.index === null) {
    if (direction === 1) return undefined
    const index = items.length - 1
    const question = items[index]!
    return { browse: { index, draft: text, recalledText: question }, text: question, cursor: 0 }
  }
  const index = browse.index + direction
  if (index < 0) return undefined
  if (index >= items.length) {
    return {
      browse: { index: null, draft: browse.draft, recalledText: "" },
      text: browse.draft,
      cursor: browse.draft.length,
    }
  }
  const question = items[index]!
  return {
    browse: { index, draft: browse.draft, recalledText: question },
    text: question,
    cursor: direction === -1 ? 0 : question.length,
  }
}
