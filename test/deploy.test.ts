import { afterEach, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { buildGui } from "../scripts/build.mjs"
import { planDeploy } from "../scripts/deploy.mjs"
import {
  environment,
  fixture as makeFixture,
  installOpencode,
} from "./helpers/opencode.ts"

const root = fileURLToPath(new URL("..", import.meta.url))
const script = join(root, "scripts", "deploy.mjs")
const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

async function fixture(withOpencode = true) {
  const paths = await makeFixture("btw-deploy-")
  roots.push(paths.root)
  if (withOpencode) await installOpencode(paths.bin)
  return paths
}

function deploy(env: NodeJS.ProcessEnv, ...args: string[]) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, env, encoding: "utf8" })
  if (result.error) throw result.error
  return result
}

async function expectDeployed(target: string) {
  expect(await readFile(join(target, "index.ts"), "utf8")).toBe(
    await readFile(join(root, "src", "index.ts"), "utf8"),
  )
}

async function expectedGui(sourceRoot = root) {
  const directory = await mkdtemp(join(tmpdir(), "btw-expected-gui-"))
  try {
    const outfile = join(directory, "gui-experimental.cjs")
    await buildGui({ outfile, sourceRoot, logLevel: "silent" })
    return await readFile(outfile, "utf8")
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

async function sourceSnapshot() {
  const source: Record<string, string> = {}
  for (const name of (await readdir(join(root, "src"))).filter((name) => /\.tsx?$/.test(name)).sort()) {
    source[name] = await readFile(join(root, "src", name), "utf8")
  }
  return source
}

async function targetSnapshot(target: string) {
  const snapshot: Record<string, string> = {}
  for (const name of (await readdir(target).catch(() => [])).sort()) {
    snapshot[name] = await readFile(join(target, name), "utf8")
  }
  return snapshot
}

function deployFrom(scriptPath: string, cwd: string, env: NodeJS.ProcessEnv, ...args: string[]) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], { cwd, env, encoding: "utf8" })
  if (result.error) throw result.error
  return result
}

async function brokenGuiTarget() {
  const paths = await fixture(false)
  const configured = join(paths.root, "configured-config")
  const env = environment(paths, { OPENCODE_CONFIG_DIR: configured })
  const target = join(configured, "plugins", "btw-followups")
  const scratch = join(root, "temp")
  await mkdir(scratch, { recursive: true })
  const source = await mkdtemp(join(scratch, "deploy-"))
  roots.push(source)
  await cp(join(root, "scripts"), join(source, "scripts"), { recursive: true, force: true })
  await cp(join(root, "src"), join(source, "src"), { recursive: true, force: true })
  await writeFile(join(source, "src", "gui", "index.tsx"), "export const broken =\n")
  await mkdir(target, { recursive: true })
  for (const name of (await readdir(join(source, "src"))).filter((name) => /\.tsx?$/.test(name))) {
    await writeFile(join(target, name), await readFile(join(source, "src", name), "utf8"))
  }
  await writeFile(join(target, "gui-experimental.cjs"), "stale bundle")
  return { env, target, source }
}

describe("deploy config discovery", () => {
  test("the host-reported directory wins over XDG_CONFIG_HOME for deploy and deploy:check", async () => {
    const paths = await fixture()
    const reported = join(paths.root, "reported-config")
    const xdg = join(paths.root, "xdg-config")
    const env = environment(paths, { XDG_CONFIG_HOME: xdg, FAKE_OPENCODE_CONFIG: reported })

    const before = deploy(env, "--check")
    expect(before.status).toBe(1)
    expect(before.stdout).toContain(reported)

    expect(deploy(env).status).toBe(0)
    await expectDeployed(join(reported, "plugins", "btw-followups"))
    expect(existsSync(join(xdg, "opencode", "plugins", "btw-followups"))).toBe(false)

    const after = deploy(env, "--check")
    expect(after.status).toBe(0)
    expect(after.stdout).toContain(reported)
  }, 30000)

  test("XDG_CONFIG_HOME selects the OpenCode directory when the host reports it", async () => {
    const paths = await fixture()
    const xdg = join(paths.root, "xdg-config")
    const env = environment(paths, { XDG_CONFIG_HOME: xdg })

    expect(deploy(env).status).toBe(0)
    await expectDeployed(join(xdg, "opencode", "plugins", "btw-followups"))
    expect(deploy(env, "--check").status).toBe(0)
  }, 30000)

  test("an unset XDG_CONFIG_HOME uses the home config directory", async () => {
    const paths = await fixture()
    const env = environment(paths)

    expect(deploy(env).status).toBe(0)
    await expectDeployed(join(paths.home, ".config", "opencode", "plugins", "btw-followups"))
    expect(deploy(env, "--check").status).toBe(0)
  }, 30000)

  test("OPENCODE_CONFIG_DIR selects the target when opencode is missing from PATH for deploy and deploy:check", async () => {
    const paths = await fixture(false)
    const configured = join(paths.root, "configured-config")
    const xdg = join(paths.root, "xdg-config")
    const env = environment(paths, { OPENCODE_CONFIG_DIR: configured, XDG_CONFIG_HOME: xdg })

    const before = deploy(env, "--check")
    expect(before.status).toBe(1)
    expect(before.stdout).toContain(configured)

    expect(deploy(env).status).toBe(0)
    await expectDeployed(join(configured, "plugins", "btw-followups"))
    expect(existsSync(join(xdg, "opencode", "plugins", "btw-followups"))).toBe(false)
    expect(existsSync(join(paths.home, ".config", "opencode", "plugins", "btw-followups"))).toBe(false)

    const after = deploy(env, "--check")
    expect(after.status).toBe(0)
    expect(after.stdout).toContain(configured)
  }, 30000)
})

describe("deploy freshness", () => {
  test("planDeploy reports a current copy as up to date with no writes", () => {
    const source = { "index.ts": "export const index = true\n", "tui.tsx": "export const tui = true\n" }
    const target = { ...source, "gui-experimental.cjs": "current bundle" }
    const plan = planDeploy({ source, built: "current bundle", target })

    expect(plan.outdated).toBe(0)
    expect(plan.missing).toEqual([])
    expect(plan.stale).toEqual([])
    expect(plan.gui).toEqual({ state: "same", outdated: false, write: null, remove: null })
    expect(plan.writes).toEqual({ files: [] })
  })

  test("planDeploy treats an installed GUI bundle with no current build as outdated", () => {
    const source = { "index.ts": "export const index = true\n" }
    const target = { ...source, "gui-experimental.cjs": "stale bundle" }
    const plan = planDeploy({ source, built: undefined, target })

    expect(plan.outdated).toBe(1)
    expect(plan.gui.state).toBe("orphan")
    expect(plan.gui.outdated).toBe(true)
    expect(plan.gui.remove).toBe("gui-experimental.cjs")
    expect(plan.gui.write).toBeNull()
  })

  test("deploy:check passes after deploy with the current sources and GUI bundle", async () => {
    const paths = await fixture(false)
    const configured = join(paths.root, "configured-config")
    const env = environment(paths, { OPENCODE_CONFIG_DIR: configured })
    const target = join(configured, "plugins", "btw-followups")

    expect(deploy(env).status).toBe(0)
    expect(await readFile(join(target, "gui-experimental.cjs"), "utf8")).toBe(await expectedGui())
    const check = deploy(env, "--check")
    expect(check.status).toBe(0)
    expect(check.stdout).toContain(target)
  }, 30000)

  test("deploy:check fails when a terminal source in the target is stale", async () => {
    const paths = await fixture(false)
    const configured = join(paths.root, "configured-config")
    const env = environment(paths, { OPENCODE_CONFIG_DIR: configured })
    const target = join(configured, "plugins", "btw-followups")

    expect(deploy(env).status).toBe(0)
    await writeFile(join(target, "index.ts"), "export const stale = true\n")
    const check = deploy(env, "--check")
    expect(check.status).toBe(1)
    expect(check.stdout).toContain("changed  index.ts")
  }, 30000)

  test("a desktop source change produces a different expected bundle and fails the plan", async () => {
    const paths = await fixture(false)
    const firstSource = join(paths.root, "source-a")
    const secondSource = join(paths.root, "source-b")
    await mkdir(firstSource, { recursive: true })
    await mkdir(secondSource, { recursive: true })
    await cp(join(root, "src"), join(firstSource, "src"), { recursive: true, force: true })
    await cp(join(root, "src"), join(secondSource, "src"), { recursive: true, force: true })
    const entry = join(secondSource, "src", "gui", "index.tsx")
    const original = await readFile(entry, "utf8")
    expect(original).toContain("Copied the side thread")
    await writeFile(entry, original.replace("Copied the side thread", "Copied the side thread (changed)"))
    const previousBundle = await expectedGui(firstSource)
    const nextBundle = await expectedGui(secondSource)
    expect(nextBundle).not.toBe(previousBundle)

    const source = await sourceSnapshot()
    const plan = planDeploy({
      source,
      built: nextBundle,
      target: { ...source, "gui-experimental.cjs": previousBundle },
    })
    expect(plan.outdated).toBe(1)
    expect(plan.gui.state).toBe("changed")
    expect(plan.gui.outdated).toBe(true)
    expect(plan.gui.write).toEqual({ name: "gui-experimental.cjs", content: nextBundle })
  }, 30000)

  test("deploy:check fails when the installed GUI bundle is stale", async () => {
    const paths = await fixture(false)
    const configured = join(paths.root, "configured-config")
    const env = environment(paths, { OPENCODE_CONFIG_DIR: configured })
    const target = join(configured, "plugins", "btw-followups")

    expect(deploy(env).status).toBe(0)
    await writeFile(join(target, "gui-experimental.cjs"), "stale bundle")
    const check = deploy(env, "--check")
    expect(check.status).toBe(1)
    expect(check.stdout).toContain("changed  gui-experimental.cjs")
  }, 30000)

  test("deploy:check does not modify the target or create a missing target", async () => {
    const paths = await fixture(false)
    const configured = join(paths.root, "configured-config")
    const env = environment(paths, { OPENCODE_CONFIG_DIR: configured })
    const target = join(configured, "plugins", "btw-followups")

    expect(deploy(env).status).toBe(0)
    await writeFile(join(target, "index.ts"), "export const stale = true\n")
    await writeFile(join(target, "gui-experimental.cjs"), "stale bundle")
    const before = await targetSnapshot(target)
    const check = deploy(env, "--check")
    expect(check.status).toBe(1)
    expect(await targetSnapshot(target)).toEqual(before)

    const missing = join(paths.root, "missing-config")
    const missingEnv = environment(paths, { OPENCODE_CONFIG_DIR: missing })
    const missingCheck = deploy(missingEnv, "--check")
    expect(missingCheck.status).toBe(1)
    expect(existsSync(missing)).toBe(false)
  }, 30000)

  test("normal deploy copies the current GUI bundle over a stale one", async () => {
    const paths = await fixture(false)
    const configured = join(paths.root, "configured-config")
    const env = environment(paths, { OPENCODE_CONFIG_DIR: configured })
    const target = join(configured, "plugins", "btw-followups")

    expect(deploy(env).status).toBe(0)
    const current = await expectedGui()
    await writeFile(join(target, "gui-experimental.cjs"), "stale bundle")
    await writeFile(join(target, "index.ts"), "export const stale = true\n")

    expect(deploy(env).status).toBe(0)
    expect(await readFile(join(target, "gui-experimental.cjs"), "utf8")).toBe(current)
    await expectDeployed(target)
    expect(deploy(env, "--check").status).toBe(0)
  }, 30000)

  test("deploy:check reports an orphan GUI bundle when the expected bundle cannot be built", async () => {
    const { env, target, source } = await brokenGuiTarget()
    const scriptPath = join(source, "scripts", "deploy.mjs")

    const check = deployFrom(scriptPath, source, env, "--check")
    expect(check.status).toBe(1)
    expect(check.stdout).toContain("extra    gui-experimental.cjs (no current build)")
    expect(await readFile(join(target, "gui-experimental.cjs"), "utf8")).toBe("stale bundle")
  }, 30000)

  test("normal deploy removes an orphan GUI bundle when the expected bundle cannot be built", async () => {
    const { env, target, source } = await brokenGuiTarget()
    const scriptPath = join(source, "scripts", "deploy.mjs")

    const run = deployFrom(scriptPath, source, env)
    expect(run.status).toBe(0)
    expect(existsSync(join(target, "gui-experimental.cjs"))).toBe(false)
    expect(await readFile(join(target, "index.ts"), "utf8")).toBe(
      await readFile(join(source, "src", "index.ts"), "utf8"),
    )
  }, 30000)
})
