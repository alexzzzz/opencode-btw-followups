import { selectionActive } from "../dialog.ts"

export type SelectionGuard = {
  readonly selecting: () => boolean
  readonly dispose: () => void
}

export const createSelectionGuard = (): SelectionGuard => {
  let dragging = false
  const down = () => {
    dragging = true
  }
  const up = () => {
    dragging = false
  }
  window.addEventListener("mousedown", down, true)
  window.addEventListener("mouseup", up, true)
  window.addEventListener("blur", up)
  return {
    selecting: () => {
      const selection = window.getSelection()
      return selectionActive(dragging, selection?.toString() ?? "")
    },
    dispose() {
      window.removeEventListener("mousedown", down, true)
      window.removeEventListener("mouseup", up, true)
      window.removeEventListener("blur", up)
    },
  }
}
