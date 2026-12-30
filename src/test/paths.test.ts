import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isEqualOrInside, pathsOverlap } from "../discovery/paths";

describe("path helpers", () => {
  it("treats a nested file as inside its mapped folder", () => {
    assert.equal(isEqualOrInside("/workspace/alpha/src/a.ts", "/workspace/alpha"), true);
    assert.equal(isEqualOrInside("/workspace/beta/src/b.ts", "/workspace/alpha"), false);
  });

  it("detects nested and identical paths as overlapping", () => {
    assert.equal(pathsOverlap("/work/shared", "/work/shared"), true);
    assert.equal(pathsOverlap("/work", "/work/nested"), true);
    assert.equal(pathsOverlap("/workspace/alpha", "/workspace/beta"), false);
  });
});
