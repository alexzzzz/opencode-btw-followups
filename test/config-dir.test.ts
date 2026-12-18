import { afterEach, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { delimiter, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const script = join(root, "scripts", "config-dir.mjs")
const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "btw-config-dir-"))
  roots.push(root)
  const bin = join(root, "bin")
  const home = join(root, "home")
  await mkdir(bin, { recursive: true })
  await mkdir(home, { recursive: true })
  return { root, bin, home }
}

function systemDirs() {
  if (process.platform !== "win32") return []
  const windows = process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows"
  return [join(windows, "System32"), windows]
}

function environment(paths: { bin: string; home: string }, extra: NodeJS.ProcessEnv = {}) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: paths.home,
    USERPROFILE: paths.home,
  }
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === "path") delete env[key]
  }
  env.PATH = [paths.bin, ...systemDirs()].join(delimiter)
  delete env.XDG_CONFIG_HOME
  delete env.OPENCODE_CONFIG_DIR
  delete env.FAKE_OPENCODE_CONFIG
  delete env.FAKE_OPENCODE_FAIL
  return { ...env, ...extra }
}

async function installOpencode(bin: string) {
  const host = join(bin, "host.mjs")
  await writeFile(
    host,
    [
      'import { homedir } from "node:os"',
      'import { join } from "node:path"',
      "if (process.env.FAKE_OPENCODE_FAIL) {",
      "  process.stderr.write(`${process.env.FAKE_OPENCODE_FAIL}\\n`)",
      "  process.exit(1)",
      "}",
      "console.log(process.env.FAKE_OPENCODE_CONFIG ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), \".config\"), \"opencode\"))",
      "",
    ].join("\n"),
  )
  if (process.platform === "win32") {
    await writeFile(join(bin, "opencode.cmd"), `@echo off\r\n"${process.execPath}" "%~dp0host.mjs" %*\r\n`)
  } else {
    const executable = join(bin, "opencode")
    await writeFile(executable, `#!/bin/sh\nexec "${process.execPath}" "${host}" "$@"\n`)
    await chmod(executable, 0o755)
  }
}

function configDir(env: NodeJS.ProcessEnv) {
  const result = spawnSync(process.execPath, [script], { cwd: root, env, encoding: "utf8" })
  if (result.error) throw result.error
  return result
}

describe("configDir", () => {
  test("falls back to the home config directory when opencode is missing from PATH", async () => {
    const paths = await fixture()
    const result = configDir(environment(paths))

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(join(paths.home, ".config", "opencode"))
  })

  test("falls back to XDG_CONFIG_HOME when opencode is missing from PATH", async () => {
    const paths = await fixture()
    const xdg = join(paths.root, "xdg-config")
    const result = configDir(environment(paths, { XDG_CONFIG_HOME: xdg }))

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(join(xdg, "opencode"))
  })

  test("OPENCODE_CONFIG_DIR wins over XDG_CONFIG_HOME and home when opencode is missing from PATH", async () => {
    const paths = await fixture()
    const configured = join(paths.root, "configured-config")
    const xdg = join(paths.root, "xdg-config")
    const result = configDir(
      environment(paths, { OPENCODE_CONFIG_DIR: configured, XDG_CONFIG_HOME: xdg }),
    )

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(configured)
  })

  test("resolves a relative OPENCODE_CONFIG_DIR to an absolute path", async () => {
    const paths = await fixture()
    const relative = join("relative", "config")
    const result = configDir(environment(paths, { OPENCODE_CONFIG_DIR: relative }))

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(resolve(root, relative))
  })

  test("returns the config directory reported by opencode over OPENCODE_CONFIG_DIR and XDG_CONFIG_HOME", async () => {
    const paths = await fixture()
    await installOpencode(paths.bin)
    const reported = join(paths.root, "reported-config")
    const configured = join(paths.root, "configured-config")
    const xdg = join(paths.root, "xdg-config")
    const result = configDir(
      environment(paths, {
        OPENCODE_CONFIG_DIR: configured,
        XDG_CONFIG_HOME: xdg,
        FAKE_OPENCODE_CONFIG: reported,
      }),
    )

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(reported)
  })

  test("throws with the reported error when opencode fails", async () => {
    const paths = await fixture()
    await installOpencode(paths.bin)
    const message = "Fehler: opencode debug paths config ist fehlgeschlagen"
    const result = configDir(environment(paths, { FAKE_OPENCODE_FAIL: message }))

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain("opencode debug paths config failed")
    expect(result.stderr).toContain(message)
  })
})
