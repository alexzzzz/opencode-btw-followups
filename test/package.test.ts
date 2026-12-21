import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))

test("npm pack builds every public entrypoint from a source checkout", async () => {
  await rm(join(root, "dist"), { recursive: true, force: true })
  const result = spawnSync("npm", ["pack", "--dry-run", "--json"], {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  })
  if (result.error) throw result.error
  expect(result.status).toBe(0)

  const packed = JSON.parse(result.stdout) as Array<{ files: Array<{ path: string }> }>
  const files = new Set(packed[0]?.files.map((file) => file.path))
  expect(files.has("dist/index.js")).toBe(true)
  expect(files.has("dist/tui.js")).toBe(true)
  expect(files.has("dist/contract.js")).toBe(true)
  expect(files.has("dist/gui-experimental.cjs")).toBe(true)

  const code = readFileSync(join(root, "dist", "gui-experimental.cjs"), "utf8")
  const loaded: { exports: { default?: { setup?: unknown } } } = { exports: {} }
  const guiRequire = (id: string) => {
    if (id === "@opencode/plugin/gui")
      return { Plugin: { define: (value: unknown) => value }, Command: "Command", ComposerPill: "ComposerPill", Style: "Style" }
    if (id === "@opencode/plugin/rpc") return { Rpc: { define: (value: unknown) => value } }
    if (id === "solid-js") return { createSignal: (value: unknown) => [() => value, () => {}] }
    if (id === "solid-js/web") return new Proxy({}, { get: () => () => {} })
    throw new Error(`Unexpected GUI require ${id}`)
  }
  new Function("module", "exports", "require", code)(loaded, loaded.exports, guiRequire)
  expect(typeof loaded.exports.default?.setup).toBe("function")
}, 15000)
