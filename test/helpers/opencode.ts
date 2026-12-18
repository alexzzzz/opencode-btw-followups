import { chmod, mkdir, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"

export function systemDirs() {
  if (process.platform !== "win32") return []
  const windows = process.env.SystemRoot ?? process.env.windir ?? "C:\\Windows"
  return [join(windows, "System32"), windows]
}

export async function fixture(prefix: string) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  const bin = join(root, "bin")
  const home = join(root, "home")
  await mkdir(bin, { recursive: true })
  await mkdir(home, { recursive: true })
  return { root, bin, home }
}

export function environment(
  paths: { bin: string; home: string },
  extra: NodeJS.ProcessEnv = {},
) {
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

export async function installOpencode(bin: string) {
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
