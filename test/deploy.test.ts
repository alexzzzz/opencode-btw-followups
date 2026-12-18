import { afterEach, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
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
  })

  test("XDG_CONFIG_HOME selects the OpenCode directory when the host reports it", async () => {
    const paths = await fixture()
    const xdg = join(paths.root, "xdg-config")
    const env = environment(paths, { XDG_CONFIG_HOME: xdg })

    expect(deploy(env).status).toBe(0)
    await expectDeployed(join(xdg, "opencode", "plugins", "btw-followups"))
    expect(deploy(env, "--check").status).toBe(0)
  })

  test("an unset XDG_CONFIG_HOME uses the home config directory", async () => {
    const paths = await fixture()
    const env = environment(paths)

    expect(deploy(env).status).toBe(0)
    await expectDeployed(join(paths.home, ".config", "opencode", "plugins", "btw-followups"))
    expect(deploy(env, "--check").status).toBe(0)
  })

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
  })
})
