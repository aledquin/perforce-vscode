import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isInsideOrEqual,
  normalizeFsPath,
  pathsOverlap,
  siblingPaths,
} from "../paths";

describe("paths", () => {
  it("normalizes trailing slashes and relative segments", () => {
    assert.equal(normalizeFsPath("/home/alvaro/ws/"), "/home/alvaro/ws");
    assert.equal(normalizeFsPath("/home/alvaro/ws/./src/../src"), "/home/alvaro/ws/src");
  });

  it("treats a file as inside its mapped folder", () => {
    assert.equal(isInsideOrEqual("/home/alvaro/ws/src/app.ts", "/home/alvaro/ws"), true);
    assert.equal(isInsideOrEqual("/home/alvaro/ws", "/home/alvaro/ws"), true);
    assert.equal(isInsideOrEqual("/home/alvaro/other/app.ts", "/home/alvaro/ws"), false);
  });

  it("does not treat sibling folders as nested", () => {
    assert.equal(siblingPaths("/home/alvaro/ws/client-a", "/home/alvaro/ws/client-b"), true);
    assert.equal(isInsideOrEqual("/home/alvaro/ws/client-a", "/home/alvaro/ws/client-b"), false);
    assert.equal(pathsOverlap("/home/alvaro/ws/client-a", "/home/alvaro/ws/client-b"), false);
  });

  it("detects nested path overlap", () => {
    assert.equal(pathsOverlap("/home/alvaro/ws", "/home/alvaro/ws/nested"), true);
    assert.equal(pathsOverlap("/home/alvaro/ws/nested", "/home/alvaro/ws"), true);
    assert.equal(pathsOverlap("/home/alvaro/ws", "/home/alvaro/ws"), true);
  });
});
