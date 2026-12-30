import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveCommandTarget } from "../services/commandTarget";
import { collectSelectedPaths, commandFilePaths } from "../services/selection";
import { buildShelveArgs } from "../services/shelveService";

describe("Source Control command arguments", () => {
  it("keeps every selected file when Source Control passes resources as separate arguments", () => {
    assert.deepEqual(
      collectSelectedPaths(
        { resourceUri: { fsPath: "/work/a.ts" } },
        { resourceUri: { fsPath: "/work/b.ts" } },
      ),
      ["/work/a.ts", "/work/b.ts"],
    );
    assert.deepEqual(
      commandFilePaths([
        { resourceUri: { fsPath: "/work/a.ts" } },
        { resourceUri: { fsPath: "/work/b.ts" } },
        { resourceUri: { fsPath: "/work/c.ts" } },
      ]),
      ["/work/a.ts", "/work/b.ts", "/work/c.ts"],
    );
  });

  it("targets every selected file when the second argument is another resource", () => {
    const opened = [
      { path: "/work/a.ts", change: "1842" },
      { path: "/work/b.ts", change: "default" },
    ];
    const target = resolveCommandTarget({
      arg: { resourceUri: { fsPath: "/work/a.ts" } },
      extra: { resourceUri: { fsPath: "/work/b.ts" } },
      clientName: "ws",
      opened,
    });
    assert.deepEqual(target?.files, ["/work/a.ts", "/work/b.ts"]);
    assert.deepEqual(target?.shelves, [
      { changelist: "1842", files: ["/work/a.ts"] },
      { changelist: "default", files: ["/work/b.ts"] },
    ]);
  });
});

describe("shelve arguments", () => {
  it("shelves a numbered changelist with -c", () => {
    assert.deepEqual(buildShelveArgs("1842", ["/work/a.ts"]), [
      "shelve",
      "-c",
      "1842",
      "/work/a.ts",
    ]);
    assert.deepEqual(buildShelveArgs("1842", []), ["shelve", "-c", "1842"]);
  });

  it("does not shelve the default changelist with -c default", () => {
    assert.throws(() => buildShelveArgs("default", ["/work/a.ts"]), /numbered changelist/i);
  });
});
