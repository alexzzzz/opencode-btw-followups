import { quickRowScroll } from "../quick.ts"

export type QuickListScroll = {
  readonly attachList: (element: HTMLDivElement | undefined) => void
  readonly attachRow: (index: number, element: HTMLButtonElement | undefined) => void
  readonly reveal: (chosen: number) => void
}

export const createQuickListScroll = (): QuickListScroll => {
  let list: HTMLDivElement | undefined
  const rows: Array<HTMLButtonElement | undefined> = []
  return {
    attachList: (element) => {
      list = element
    },
    attachRow: (index, element) => {
      rows[index] = element
    },
    reveal: (chosen) => {
      const container = list
      const row = rows[chosen]
      if (!container || !row) return
      const target = quickRowScroll(
        { scrollTop: container.scrollTop, clientHeight: container.clientHeight },
        { top: row.offsetTop, height: row.offsetHeight },
      )
      if (target !== container.scrollTop) container.scrollTop = target
    },
  }
}
