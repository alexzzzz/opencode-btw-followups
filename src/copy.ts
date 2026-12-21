import type { Turn } from "./prompt.ts"

export const threadCopy = (turns: readonly Turn[]) =>
  turns.map((turn) => `Q: ${turn.question}\n\nA: ${turn.answer}`).join("\n\n")
