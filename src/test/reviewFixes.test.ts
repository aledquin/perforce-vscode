import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveP4Port } from "../p4/resolveP4Port";
import { readFileState } from "../services/fileActions";
import {
  changelistForOpenedFile,
  filesForChangelist,
  resolveCommandTarget,
  selectedCommandPaths,
  syncRootsForAssignment,
} from "../services/commandTarget";
import type { P4Result, P4Runner } from "../p4/p4Cli";

describe("P4PORT from p4 set", () => {
  it("keeps only the port token when p4 set appends the source", async () => {
    assert.equal(
      await resolveP4Port({
        envPort: "",
        p4SetOutput: "P4PORT=ssl:1666 (config '/home/dev/.p4config')\n",
        p4ConfigText: "",
      }),
      "ssl:1666",
    );
  });
});

describe("command targeting", () => {
  const opened = [
    { path: "/work/a.ts", change: "1842" },
    { path: "/work/b.ts", change: "default" },
    { path: "/work/c.ts", change: "new" },
  ];

  it("submits and shelves the changelist that owns the selected file", () => {
    assert.equal(changelistForOpenedFile(opened, "/work/a.ts"), "1842");
    const target = resolveCommandTarget({
      arg: { resourceUri: { fsPath: "/work/a.ts" } },
      clientName: "ws",
      opened,
    });
    assert.equal(target?.changelist, "1842");
    assert.deepEqual(target?.files, ["/work/a.ts"]);
  });

  it("treats change new as the default changelist", () => {
    assert.deepEqual(filesForChangelist(opened, "default"), ["/work/b.ts", "/work/c.ts"]);
  });

  it("does not fall back to the active editor when a group command has no file selection", () => {
    assert.deepEqual(
      selectedCommandPaths({ id: "1842", resourceStates: [] }, undefined, "/work/other.ts"),
      [],
    );
  });

  it("treats a shelved group as shelf work, not the pending changelist", () => {
    const target = resolveCommandTarget({
      arg: {
        id: "1842-shelved",
        resourceStates: [{ resourceUri: { fsPath: "/work/a.ts" } }],
      },
      clientName: "ws",
      opened,
    });
    assert.equal(target?.kind, "shelved");
    assert.equal(target?.changelist, "1842");
    assert.deepEqual(target?.files, ["/work/a.ts"]);
  });

  it("groups a multi-file shelve by each file's owning changelist", () => {
    const target = resolveCommandTarget({
      arg: { resourceUri: { fsPath: "/work/a.ts" } },
      extra: [
        { resourceUri: { fsPath: "/work/a.ts" } },
        { resourceUri: { fsPath: "/work/b.ts" } },
      ],
      clientName: "ws",
      opened,
    });
    assert.deepEqual(target?.shelves, [
      { changelist: "1842", files: ["/work/a.ts"] },
      { changelist: "default", files: ["/work/b.ts"] },
    ]);
  });
});

describe("per-client sync roots", () => {
  it("syncs only the mapped paths that belong to the open Explorer folders", () => {
    assert.deepEqual(
      syncRootsForAssignment(["/repo/client-a", "/repo/client-b"], ["/repo"]),
      ["/repo/client-a", "/repo/client-b"],
    );
    assert.deepEqual(syncRootsForAssignment(["/repo/client-a"], ["/repo/client-a/src"]), [
      "/repo/client-a/src",
    ]);
  });
});

describe("fstat failures", () => {
  it("does not classify a failed fstat as untracked", async () => {
    const p4: P4Runner = {
      async run(): Promise<P4Result> {
        return { code: 1, stdout: "", stderr: "Connect to server failed" };
      },
    };
    assert.equal(await readFileState(p4, "ws", "/work/a.ts"), "unknown");
  });
});
