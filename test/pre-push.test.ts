import { afterEach, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

function git(cwd: string, args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (result.error) throw result.error
  return result
}

function gitOk(cwd: string, args: string[]) {
  const result = git(cwd, args)
  expect(result.status, `git ${args.join(" ")}\n${result.stderr}`).toBe(0)
  return result
}

type FixtureOptions = {
  readonly gitignore?: string
  readonly files?: readonly string[]
  readonly manifest?: Record<string, unknown>
}

async function fixture(options: FixtureOptions = {}) {
  const temporary = await mkdtemp(join(tmpdir(), "btw-pre-push-"))
  roots.push(temporary)
  const remote = join(temporary, "remote.git")
  const repository = join(temporary, "repository")
  const published = join(temporary, "published.txt")
  await mkdir(remote)
  await mkdir(join(repository, "src"), { recursive: true })
  await mkdir(join(repository, "scripts"), { recursive: true })

  gitOk(temporary, ["init", "--bare", remote])
  gitOk(repository, ["init", "-b", "main"])

  await cp(join(root, ".githooks"), join(repository, ".githooks"), { recursive: true })
  if (options.gitignore !== undefined) {
    await writeFile(join(repository, ".gitignore"), options.gitignore)
  }
  await writeFile(
    join(repository, "package.json"),
    `${JSON.stringify(
      {
        name: "@test/pre-push",
        version: "1.0.0",
        files: options.files ?? ["dist", "src", "README.md", "LICENSE"],
        ...(options.manifest ?? {}),
      },
      null,
      2,
    )}\n`,
  )
  await writeFile(join(repository, "src", "tracked.ts"), "export const tracked = true\n")
  await writeFile(
    join(repository, "scripts", "publish-registry.mjs"),
    `import { appendFileSync } from "node:fs"\nappendFileSync(${JSON.stringify(published)}, "published\\n")\n`,
  )
  gitOk(repository, ["add", "."])
  gitOk(repository, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "initial"])

  return { repository, remote, published }
}

function pushMain(repository: string, remote: string) {
  return git(repository, ["-c", "core.hooksPath=.githooks", "push", remote, "main"])
}

function remoteMainExists(remote: string) {
  return git(remote, ["rev-parse", "--verify", "refs/heads/main"]).status === 0
}

describe("pre-push hook", () => {
  test("refuses untracked packaged files before publishing, then lets the clean tree publish", async () => {
    const { repository, remote, published } = await fixture()
    const untrackedSource = join(repository, "src", "untracked.ts")
    const untrackedDist = join(repository, "dist", "untracked.js")
    await writeFile(untrackedSource, "export const untracked = true\n")
    await mkdir(join(repository, "dist"))
    await writeFile(untrackedDist, "export const untracked = true\n")

    const refused = pushMain(repository, remote)

    expect(refused.status).not.toBe(0)
    expect(`${refused.stdout}${refused.stderr}`).toContain("src/untracked.ts")
    expect(`${refused.stdout}${refused.stderr}`).toContain("dist/untracked.js")
    expect(existsSync(published)).toBe(false)
    expect(remoteMainExists(remote)).toBe(false)

    await rm(untrackedSource)
    await rm(untrackedDist)

    const clean = pushMain(repository, remote)

    expect(clean.status, `${clean.stdout}${clean.stderr}`).toBe(0)
    expect(existsSync(published)).toBe(true)
    expect(remoteMainExists(remote)).toBe(true)
  }, 45000)

  test("ignores untracked files outside packaged paths", async () => {
    const { repository, remote, published } = await fixture()
    await writeFile(join(repository, "scratch.txt"), "not packaged\n")

    const result = pushMain(repository, remote)

    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0)
    expect(existsSync(published)).toBe(true)
    expect(remoteMainExists(remote)).toBe(true)
  }, 30000)

  test("refuses ignored untracked files under packaged source and distribution paths", async () => {
    const { repository, remote, published } = await fixture({
      gitignore: "dist/\nsrc/generated/\n",
    })
    await mkdir(join(repository, "dist"))
    await writeFile(join(repository, "dist", "untracked.js"), "export const untracked = true\n")
    await mkdir(join(repository, "src", "generated"))
    await writeFile(join(repository, "src", "generated", "secret.ts"), "export const secret = true\n")

    const refused = pushMain(repository, remote)
    const output = `${refused.stdout}${refused.stderr}`

    expect(refused.status).not.toBe(0)
    expect(output).toContain("dist/untracked.js")
    expect(output).toContain("src/generated/secret.ts")
    expect(existsSync(published)).toBe(false)
    expect(remoteMainExists(remote)).toBe(false)
  }, 45000)

  test("matches packaged glob entries and applies negations in order", async () => {
    const globbed = await fixture({
      files: ["dist", "src/**/*.ts", "README.md", "LICENSE"],
    })
    await writeFile(join(globbed.repository, "src", "extra.ts"), "export const extra = true\n")

    const refused = pushMain(globbed.repository, globbed.remote)
    const output = `${refused.stdout}${refused.stderr}`

    expect(refused.status).not.toBe(0)
    expect(output).toContain("src/extra.ts")
    expect(existsSync(globbed.published)).toBe(false)

    const negated = await fixture({
      files: ["src/**", "!src/private/**"],
    })
    await mkdir(join(negated.repository, "src", "private"))
    await writeFile(join(negated.repository, "src", "private", "notes.ts"), "export const notes = 1\n")

    const allowed = pushMain(negated.repository, negated.remote)
    expect(allowed.status, `${allowed.stdout}${allowed.stderr}`).toBe(0)
    expect(existsSync(negated.published)).toBe(true)
    expect(remoteMainExists(negated.remote)).toBe(true)
  }, 45000)

  test("allows ignored files under publishGenerated paths and refuses other ignored files", async () => {
    const { repository, remote, published } = await fixture({
      gitignore: "dist/\nsrc/generated/\n",
      files: ["dist", "src", "README.md", "LICENSE"],
      manifest: {
        publishGenerated: ["dist"],
      },
    })
    await mkdir(join(repository, "dist"))
    await writeFile(join(repository, "dist", "index.js"), "export default {}\n")
    await writeFile(join(repository, "dist", "tui.js"), "export default {}\n")
    await mkdir(join(repository, "src", "generated"))
    await writeFile(join(repository, "src", "generated", "secret.ts"), "export const secret = true\n")

    const refused = pushMain(repository, remote)
    const output = `${refused.stdout}${refused.stderr}`

    expect(refused.status).not.toBe(0)
    expect(output).toContain("src/generated/secret.ts")
    expect(output).not.toContain("dist/index.js")
    expect(output).not.toContain("dist/tui.js")
    expect(existsSync(published)).toBe(false)

    await rm(join(repository, "src", "generated"), { recursive: true, force: true })
    const clean = pushMain(repository, remote)
    expect(clean.status, `${clean.stdout}${clean.stderr}`).toBe(0)
    expect(existsSync(published)).toBe(true)
    expect(remoteMainExists(remote)).toBe(true)
  }, 45000)
})
