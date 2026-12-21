// Copies the sources the terminal half of the plugin runs from, and the built
// GUI bundle the desktop app loads.
//
// The running TUI loads this plugin from `<config>/plugins/btw-followups` rather
// than from the repository: the directory is discovered by name, and the host
// reloads the modules when a file changes. The desktop app loads a CommonJS
// bundle from the same directory, so the current GUI bundle is built from the
// sources into a temporary directory and copied beside the sources as
// `gui-experimental.cjs`. A change that is not copied there is a change the
// window never sees, and a target left behind runs the old code without saying
// so. `--check` builds the expected bundle in a temporary directory and compares
// without writing to the target, for the times the question is only whether the
// window is running what the tree holds. An installed bundle with no current
// expected bundle is outdated: the check fails, and deploy removes it.

import { mkdir, mkdtemp, readFile, readdir, rm, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { buildGui } from "./build.mjs"
import { configDir } from "./config-dir.mjs"

const root = fileURLToPath(new URL("..", import.meta.url))
const guiName = "gui-experimental.cjs"

const copies = (name) => [".ts", ".tsx"].includes(extname(name))

const read = async (path) => {
  try {
    return await readFile(path, "utf8")
  } catch {
    return undefined
  }
}

const planGui = (built, installed) => {
  const expected = built !== undefined && built !== null
  if (expected) {
    if (installed === undefined) {
      return {
        state: "new",
        outdated: true,
        counted: true,
        line: `new      ${guiName}`,
        write: { name: guiName, content: built },
        remove: null,
      }
    }
    if (installed !== built) {
      return {
        state: "changed",
        outdated: true,
        counted: true,
        line: `changed  ${guiName}`,
        write: { name: guiName, content: built },
        remove: null,
      }
    }
    return {
      state: "same",
      outdated: false,
      counted: true,
      line: `same     ${guiName}`,
      write: null,
      remove: null,
    }
  }
  if (installed !== undefined) {
    return {
      state: "orphan",
      outdated: true,
      counted: true,
      line: `extra    ${guiName} (no current build)`,
      write: null,
      remove: guiName,
    }
  }
  return {
    state: "absent",
    outdated: false,
    counted: false,
    line: null,
    write: null,
    remove: null,
  }
}

export function planDeploy({ source = {}, built, target = {} }) {
  const names = Object.keys(source).filter(copies).sort()
  const wanted = new Set(names)
  const missing = []
  const stale = []
  const same = []

  for (const name of names) {
    const before = target[name]
    const after = source[name]
    if (before === undefined) missing.push(name)
    else if (before !== after) stale.push(name)
    else same.push(name)
  }

  const extra = Object.keys(target)
    .filter((name) => copies(name) && !wanted.has(name))
    .sort()

  const guiPlan = planGui(built, target[guiName])
  const report = [
    ...missing.map((name) => `new      ${name}`),
    ...stale.map((name) => `changed  ${name}`),
    ...same.map((name) => `same     ${name}`),
    ...extra.map((name) => `extra    ${name} (not in src)`),
    ...(guiPlan.line === null ? [] : [guiPlan.line]),
  ]
  const outdated = missing.length + stale.length + (guiPlan.outdated ? 1 : 0)
  const total = names.length + (guiPlan.counted ? 1 : 0)

  return {
    missing,
    stale,
    extra,
    gui: {
      state: guiPlan.state,
      outdated: guiPlan.outdated,
      write: guiPlan.write,
      remove: guiPlan.remove,
    },
    outdated,
    total,
    report,
    writes: {
      files: [...missing, ...stale].map((name) => ({ name, content: source[name] })),
    },
  }
}

async function snapshotSource(sourceDir) {
  const snapshot = {}
  const names = (await readdir(sourceDir).catch(() => [])).filter(copies).sort()
  for (const name of names) {
    const content = await read(join(sourceDir, name))
    if (content !== undefined) snapshot[name] = content
  }
  return snapshot
}

async function snapshotTarget(targetDir) {
  const snapshot = {}
  const names = await readdir(targetDir).catch(() => [])
  for (const name of names) {
    if (!copies(name) && name !== guiName) continue
    const content = await read(join(targetDir, name))
    if (content !== undefined) snapshot[name] = content
  }
  return snapshot
}

async function currentGui() {
  const temporary = await mkdtemp(join(tmpdir(), "btw-deploy-"))
  try {
    const outfile = join(temporary, guiName)
    try {
      await buildGui({ outfile, logLevel: "silent" })
      return await readFile(outfile, "utf8")
    } catch {
      return undefined
    }
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

async function main() {
  const check = process.argv.includes("--check")
  const source = join(root, "src")
  const target = join(await configDir(), "plugins", "btw-followups")
  const built = await currentGui()
  const plan = planDeploy({
    source: await snapshotSource(source),
    built,
    target: await snapshotTarget(target),
  })

  if (plan.report.length > 0) console.log(plan.report.join("\n"))

  if (check) {
    console.log(
      plan.outdated === 0
        ? `\n${target} holds every source in src/ and the built GUI bundle.`
        : `\n${plan.outdated} of ${plan.total} sources in ${target} are behind. Run bun run deploy.`,
    )
    process.exit(plan.outdated === 0 ? 0 : 1)
  }

  if (plan.outdated > 0) {
    await mkdir(target, { recursive: true })
    for (const write of plan.writes.files) {
      await writeFile(join(target, write.name), write.content)
    }
    if (plan.gui.write) {
      await writeFile(join(target, plan.gui.write.name), plan.gui.write.content)
    }
    if (plan.gui.remove) {
      await unlink(join(target, plan.gui.remove)).catch(() => {})
    }
  }

  console.log(
    plan.outdated === 0
      ? `\n${target} holds every source in src/ and the built GUI bundle.`
      : `\n${plan.outdated} of ${plan.total} sources copied to ${target}.`,
  )

  if (plan.extra.length > 0) {
    console.log(`Left ${plan.extra.length} files alone: ${plan.extra.join(", ")}.`)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  await main()
}
