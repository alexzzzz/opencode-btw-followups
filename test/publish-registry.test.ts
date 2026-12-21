import { describe, expect, test } from "bun:test"
import { planFailedPublishCleanup, removeFailedPublishFiles } from "../scripts/publish-registry.mjs"

const tarballTempRemote = "/srv/npm-registry/.tarball-btw-1760000000000-1234.tmp"
const tarballFinalRemote = "/srv/npm-registry/tarballs/@alexzzzz/btw/btw-2.2.4.tgz"

describe("planFailedPublishCleanup", () => {
  test("a failure after uploading the tarball before moving it removes only the remote temporary tarball", () => {
    expect(
      planFailedPublishCleanup({
        metadataCommitted: false,
        tarballUploaded: true,
        tarballMoved: false,
        tarballTempRemote,
        tarballFinalRemote,
      }),
    ).toEqual([tarballTempRemote])
  })

  test("a failure after moving the tarball before committing metadata removes the temporary and final tarball", () => {
    expect(
      planFailedPublishCleanup({
        metadataCommitted: false,
        tarballUploaded: true,
        tarballMoved: true,
        tarballTempRemote,
        tarballFinalRemote,
      }),
    ).toEqual([tarballTempRemote, tarballFinalRemote])
  })

  test("a failure before any tarball upload removes no remote tarball", () => {
    expect(
      planFailedPublishCleanup({
        metadataCommitted: false,
        tarballUploaded: false,
        tarballMoved: false,
        tarballTempRemote,
        tarballFinalRemote,
      }),
    ).toEqual([])
  })

  test("a failure after the packument metadata is committed removes nothing", () => {
    expect(
      planFailedPublishCleanup({
        metadataCommitted: true,
        tarballUploaded: true,
        tarballMoved: true,
        tarballTempRemote,
        tarballFinalRemote,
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
