import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { isEqualOrInside } from "../discovery/paths";
import { realFsPath, workspaceVisiblePaths } from "../discovery/realPath";
import { providerClaimsPath } from "../discovery/assignProviders";
import { changelistForOpenedFile } from "../services/commandTarget";

describe("symlink client paths", () => {
  it("resolves a workspace symlink to the real client path", () => {
    const root = mkdtempSync(join(tmpdir(), "p4-symlink-"));
    const clientRoot = join(root, "client");
    const linkRoot = join(root, "workspace");
    mkdirSync(clientRoot);
    writeFileSync(join(clientRoot, "app.ts"), "export {};\n");
    symlinkSync(clientRoot, linkRoot);

    const selected = join(linkRoot, "app.ts");
    assert.equal(isEqualOrInside(selected, clientRoot), false);
    assert.equal(realFsPath(selected), join(clientRoot, "app.ts"));
    assert.equal(
      providerClaimsPath(
        { clientName: "workshop", mappedPaths: [clientRoot], rootUriPath: clientRoot },
        realFsPath(selected),
      ),
      true,
    );
  });

  it("keeps the real parent when the selected file is already gone", () => {
    const root = mkdtempSync(join(tmpdir(), "p4-symlink-"));
    const clientRoot = join(root, "client");
    const linkRoot = join(root, "workspace");
    mkdirSync(clientRoot);
    symlinkSync(clientRoot, linkRoot);

    assert.equal(realFsPath(join(linkRoot, "missing.ts")), join(clientRoot, "missing.ts"));
  });

  it("also names the workspace symlink path for Explorer menus", () => {
    const root = mkdtempSync(join(tmpdir(), "p4-symlink-"));
    const clientRoot = join(root, "client");
    const linkRoot = join(root, "workspace");
    mkdirSync(clientRoot);
    symlinkSync(clientRoot, linkRoot);

    assert.deepEqual(workspaceVisiblePaths(join(clientRoot, "app.ts"), [
      { visiblePath: linkRoot, realPath: clientRoot },
    ]).sort(), [join(clientRoot, "app.ts"), join(linkRoot, "app.ts")].sort());
  });

  it("matches an opened file only after the symlink path is resolved", () => {
    const root = mkdtempSync(join(tmpdir(), "p4-symlink-"));
    const clientRoot = join(root, "client");
    const linkRoot = join(root, "workspace");
    mkdirSync(clientRoot);
    writeFileSync(join(clientRoot, "app.ts"), "export {};\n");
    symlinkSync(clientRoot, linkRoot);

    const opened = [{ path: join(clientRoot, "app.ts"), change: "1842" }];
    assert.equal(changelistForOpenedFile(opened, join(linkRoot, "app.ts")), undefined);
    assert.equal(changelistForOpenedFile(opened, realFsPath(join(linkRoot, "app.ts"))), "1842");
  });
});
