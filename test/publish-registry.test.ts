import { describe, expect, test } from "bun:test"
import { planFailedPublishCleanup, removeFailedPublishFiles } from "../scripts/publish-registry.mjs"

const metadataTempRemote = "/srv/npm-registry/.metadata-btw-1760000000000-1234.tmp"
const tarballTempRemote = "/srv/npm-registry/.tarball-btw-1760000000000-1234.tmp"
const tarballFinalRemote = "/srv/npm-registry/tarballs/@alexzzzz/btw/btw-2.2.4.tgz"

const tarballPaths = {
  metadataTemp: null,
  tarballTemp: tarballTempRemote,
  tarballFinal: tarballFinalRemote,
}

const allPaths = {
  metadataTemp: metadataTempRemote,
  tarballTemp: tarballTempRemote,
  tarballFinal: tarballFinalRemote,
}

describe("planFailedPublishCleanup", () => {
  test("a failure during the tarball upload attempt removes the remote temporary tarball", () => {
    expect(
      planFailedPublishCleanup({
        progress: "tarball-upload-attempted",
        paths: tarballPaths,
      }),
    ).toEqual([tarballTempRemote])
  })

  test("a failure after moving the tarball before committing metadata removes the temporary and final tarball", () => {
    expect(
      planFailedPublishCleanup({
        progress: "tarball-moved",
        paths: tarballPaths,
      }),
    ).toEqual([tarballTempRemote, tarballFinalRemote])
  })

  test("a failure during the metadata step removes the temporary metadata and created tarballs", () => {
    expect(
      planFailedPublishCleanup({
        progress: "tarball-moved",
        paths: allPaths,
      }),
    ).toEqual([metadataTempRemote, tarballTempRemote, tarballFinalRemote])
  })

  test("a failure before any tarball upload removes no remote tarball", () => {
    expect(
      planFailedPublishCleanup({
        progress: "before-upload",
        paths: tarballPaths,
      }),
    ).toEqual([])
  })

  test("a failure after the packument metadata is committed removes nothing", () => {
    expect(
      planFailedPublishCleanup({
        progress: "metadata-committed",
        paths: allPaths,
      }),
    ).toEqual([])
  })
})

describe("removeFailedPublishFiles", () => {
  test("a removal error is ignored and later removals still run", () => {
    const attempted: string[] = []
    expect(() =>
      removeFailedPublishFiles([tarballTempRemote, tarballFinalRemote], (path: string) => {
        attempted.push(path)
        if (path === tarballTempRemote) throw new Error("ssh removal failed")
      }),
    ).not.toThrow()
    expect(attempted).toEqual([tarballTempRemote, tarballFinalRemote])
  })
})
