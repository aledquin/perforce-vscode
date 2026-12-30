import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { havePrintTargets, isMissingHave } from "../p4/havePrint";
import { commandFilePaths } from "../services/selection";

describe("Open Changes command arguments", () => {
  it("reads a file URI from a row click", () => {
    assert.deepEqual(commandFilePaths([{ fsPath: "/work/app.ts" }, { preserveFocus: false }]), [
      "/work/app.ts",
    ]);
  });

  it("reads Source Control resource states from the Open Changes icon", () => {
    assert.deepEqual(
      commandFilePaths([{ resourceUri: { fsPath: "/work/app.ts" } }]),
      ["/work/app.ts"],
    );
  });

  it("reads every selected Source Control file", () => {
    assert.deepEqual(
      commandFilePaths([
        { resourceUri: { fsPath: "/work/a.ts" } },
        { resourceUri: { fsPath: "/work/b.ts" } },
      ]),
      ["/work/a.ts", "/work/b.ts"],
    );
  });
});

describe("have revision print targets", () => {
  it("prints the depot have revision before the local path", () => {
    assert.deepEqual(havePrintTargets("/work/app.ts", "//depot/app.ts"), [
      "//depot/app.ts#have",
      "/work/app.ts#have",
    ]);
  });

  it("treats a missing have revision as empty content", () => {
    assert.equal(isMissingHave("//depot/new.ts#have - no such file(s)."), true);
    assert.equal(isMissingHave("Connect to server failed"), false);
  });
});
