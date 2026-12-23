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

async function fixture() {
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
  await writeFile(
    join(repository, "package.json"),
    `${JSON.stringify(
      {
        name: "@test/pre-push",
        version: "1.0.0",
        files: ["dist", "src", "README.md", "LICENSE"],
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
})
