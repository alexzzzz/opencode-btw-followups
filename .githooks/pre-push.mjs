#!/usr/bin/env node
// Pre-push auto-publish for pushes to main.
//
// The publish scripts keep package.json bumped after a successful upload.
// This hook runs that script, commits the bump as `chore: release <version>`,
// and asks for one more `git push` so the release commit is included. A marker
// in the git directory makes that second push skip the publish step.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import path from "node:path"
import process from "node:process"

const cwd = process.cwd()
const ZERO_SHA = /^0+$/

function fail(message) {
  console.error(`[pre-push] ${message}`)
  process.exit(1)
}

function git(args, options = {}) {
  return spawnSync("git", args, { cwd, encoding: "utf8", ...options })
}

function runGit(args) {
  const result = git(args)
  if (result.error) fail(`git ${args.join(" ")} failed: ${result.error.message}`)
  if (result.status !== 0) fail(result.stderr.trim() || `git ${args.join(" ")} exited with ${result.status}`)
  return result.stdout.trim()
}

function readPackage() {
  try {
    return JSON.parse(readFileSync(packageJsonPath, "utf8"))
  } catch (error) {
    fail(`cannot read package.json: ${error.message}`)
  }
}

const normalizeEntry = (entry) =>
  entry.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "").replace(/\/+$/, "")

const normalizeFile = (file) => file.replace(/\\/g, "/").replace(/^\.\//, "")

const hasGlob = (pattern) => /[*?[\]{}]/.test(pattern)

function expandBraces(pattern) {
  const open = pattern.indexOf("{")
  if (open === -1) return [pattern]
  const close = pattern.indexOf("}", open + 1)
  if (close === -1) return [pattern]
  const before = pattern.slice(0, open)
  const after = pattern.slice(close + 1)
  return pattern
    .slice(open + 1, close)
    .split(",")
    .flatMap((part) => expandBraces(`${before}${part}${after}`))
}

const globCache = new Map()

function globPatterns(pattern) {
  const cached = globCache.get(pattern)
  if (cached) return cached
  const compiled = expandBraces(pattern).map((alternative) => {
    let source = ""
    for (let index = 0; index < alternative.length; index++) {
      const char = alternative[index]
      if (char === "*") {
        if (alternative[index + 1] === "*") {
          index += 1
          if (alternative[index + 1] === "/") {
            index += 1
            source += "(?:.*/)?"
          } else {
            source += ".*"
          }
        } else {
          source += "[^/]*"
        }
      } else if (char === "?") {
        source += "[^/]"
      } else if (char === "[") {
        const close = alternative.indexOf("]", index + 1)
        if (close === -1) {
          source += "\\["
        } else {
          let body = alternative.slice(index + 1, close)
          if (body.startsWith("!")) body = `^${body.slice(1)}`
          source += `[${body.replace(/\\/g, "\\\\")}]`
          index = close
        }
      } else {
        source += char.replace(/[.+^${}()|\\]/g, "\\$&")
      }
    }
    return new RegExp(`^${source}$`)
  })
  globCache.set(pattern, compiled)
  return compiled
}

function patternMatches(pattern, file) {
  if (!hasGlob(pattern)) return file === pattern || file.startsWith(`${pattern}/`)
  const patterns = globPatterns(pattern)
  const matches = (candidate) => patterns.some((regex) => regex.test(candidate))
  if (matches(file)) return true
  let slash = file.lastIndexOf("/")
  while (slash > 0) {
    if (matches(file.slice(0, slash))) return true
    slash = file.lastIndexOf("/", slash - 1)
  }
  return false
}

function packagedPathEntries(pkg) {
  const entries = Array.isArray(pkg.files) ? pkg.files : []
  return entries
    .filter((entry) => typeof entry === "string")
    .map((entry) => {
      const negated = entry.startsWith("!")
      const raw = negated ? entry.slice(1) : entry
      return { negated, pattern: normalizeEntry(raw) }
    })
    .filter((entry) => entry.pattern !== "")
}

function isPackagedPath(file, entries) {
  if (file === "package.json") return true
  let included = false
  for (const entry of entries) {
    if (patternMatches(entry.pattern, file)) included = !entry.negated
  }
  return included
}

function staticRoot(pattern) {
  if (!hasGlob(pattern)) return pattern
  const prefix = pattern.slice(0, pattern.search(/[*?[\]{}]/))
  if (prefix === "") return "."
  const slash = prefix.lastIndexOf("/")
  return slash === -1 ? "." : prefix.slice(0, slash) || "."
}

function packagedRoots(entries) {
  const roots = new Set(["package.json"])
  for (const entry of entries) {
    if (!entry.negated) roots.add(staticRoot(entry.pattern))
  }
  return [...roots]
}

function pathspecs(roots) {
  return roots.map((root) => (root === "." ? "." : `:(literal)${root}`))
}

function listedUntracked(args, roots) {
  const listed = runGit(["ls-files", ...args, "-z", "--", ...pathspecs(roots)])
  return listed
    .split("\0")
    .filter(Boolean)
    .map(normalizeFile)
}

function entrypointPaths(pkg) {
  const paths = new Set()
  const add = (value) => {
    if (typeof value === "string") {
      const normalized = normalizeEntry(value)
      if (normalized !== "" && !normalized.startsWith("node_modules/")) paths.add(normalized)
    } else if (Array.isArray(value)) {
      for (const item of value) add(item)
    } else if (value !== null && typeof value === "object") {
      for (const item of Object.values(value)) add(item)
    }
  }
  for (const field of ["main", "module", "types", "typings", "bin", "exports"]) add(pkg[field])
  return paths
}

function untrackedPackagedFiles(pkg, entries) {
  const roots = packagedRoots(entries)
  const generated = entrypointPaths(pkg)
  const ignored = generated.size > 0 ? new Set(listedUntracked(["--others", "--ignored", "--exclude-standard"], roots)) : undefined
  return listedUntracked(["--others"], roots)
    .filter((file) => isPackagedPath(file, entries))
    .filter((file) => !(ignored?.has(file) === true && generated.has(file)))
}

const input = readFileSync(0, "utf8")
const mainUpdates = input
  .split(/\r?\n/)
  .filter(Boolean)
  .map((line) => line.trim().split(/\s+/))
  .filter(
    (parts) =>
      parts.length >= 4 &&
      parts[2] === "refs/heads/main" &&
      !ZERO_SHA.test(parts[1]) &&
      parts[1] !== parts[3],
  )

if (mainUpdates.length === 0) process.exit(0)

const head = runGit(["rev-parse", "HEAD"])
if (!mainUpdates.some((parts) => parts[1] === head)) {
  fail("Only a push of the checked-out main commit can auto-publish. Switch to main and push it.")
}

const packageJsonPath = path.join(cwd, "package.json")
const publishScript = path.join(cwd, "scripts", "publish-registry.mjs")
if (!existsSync(packageJsonPath) || !existsSync(publishScript)) {
  fail("package.json or scripts/publish-registry.mjs is missing; cannot publish.")
}

let pkg = readPackage()
const name = pkg.name ?? "package"
const gitDir = runGit(["rev-parse", "--absolute-git-dir"])
const markerPath = path.join(gitDir, "pre-push-published-head")

if (existsSync(markerPath) && readFileSync(markerPath, "utf8").trim() === head) {
  console.log(`[pre-push] ${name}@${pkg.version} was already published for ${head.slice(0, 7)}; continuing push.`)
  process.exit(0)
}

const dirty = runGit(["status", "--porcelain", "--untracked-files=no"])
if (dirty !== "") {
  fail("Working tree has uncommitted tracked changes. Commit or stash them before pushing main so the published package matches the commit.")
}

const untracked = untrackedPackagedFiles(pkg, packagedPathEntries(pkg))
if (untracked.length > 0) {
  fail(
    `Untracked files under packaged paths are absent from the commit:\n${untracked.map((file) => `  ${file}`).join("\n")}\nAdd or remove them before pushing main so the published package matches the commit.`,
  )
}

console.log(`[pre-push] Publishing ${name}@${pkg.version} before pushing main...`)
const published = spawnSync(process.execPath, [publishScript], { cwd, stdio: "inherit", env: process.env })
if (published.error) fail(`Could not run publish-registry.mjs: ${published.error.message}`)
if (published.status !== 0) fail(`Publish failed with exit code ${published.status ?? "unknown"}; push aborted.`)

pkg = readPackage()
const version = pkg.version ?? "unknown"
const changed = runGit(["status", "--porcelain", "--untracked-files=no"])

if (changed !== "") {
  const staged = git(["add", "--update"])
  if (staged.status !== 0) {
    fail(`Published ${name}@${version}, but staging the release changes failed. Commit them manually before pushing.`)
  }
  const committed = spawnSync("git", ["commit", "-m", `chore: release ${version}`], { cwd, stdio: "inherit" })
  if (committed.error || committed.status !== 0) {
    fail(`Published ${name}@${version}, but committing the release changes failed. Commit them manually before pushing.`)
  }
  const releaseHead = runGit(["rev-parse", "HEAD"])
  writeFileSync(markerPath, `${releaseHead}\n`, "utf8")
  console.log(`[pre-push] Published ${name}@${version} and created release commit ${releaseHead.slice(0, 7)}. Push again to send it.`)
  process.exit(1)
}

writeFileSync(markerPath, `${head}\n`, "utf8")
console.log(`[pre-push] Published ${name}@${version}.`)
