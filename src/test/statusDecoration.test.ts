import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decorationEntriesFromChangelists, statusDecoration } from "../scm/statusDecoration";

describe("status decorations", () => {
  it("marks deleted files with a red D", () => {
    assert.deepEqual(statusDecoration("delete"), {
      letter: "D",
      tooltip: "Deleted",
      color: "gitDecoration.deletedResourceForeground",
      strikeThrough: true,
      propagate: false,
    });
  });

  it("marks added files with a green A", () => {
    assert.equal(statusDecoration("add")?.letter, "A");
    assert.equal(statusDecoration("add")?.color, "gitDecoration.addedResourceForeground");
    assert.equal(statusDecoration("branch")?.letter, "A");
  });

  it("marks edited and integrated files with a mustard M", () => {
    assert.equal(statusDecoration("edit")?.letter, "M");
    assert.equal(statusDecoration("edit")?.color, "gitDecoration.modifiedResourceForeground");
    assert.equal(statusDecoration("integrate")?.letter, "M");
  });

  it("marks untracked files with a blue U", () => {
    assert.equal(statusDecoration("untracked")?.letter, "U");
    assert.equal(statusDecoration("untracked")?.color, "gitDecoration.untrackedResourceForeground");
  });

  it("marks moved files with R and unresolved files with !", () => {
    assert.equal(statusDecoration("move/add")?.letter, "R");
    assert.equal(statusDecoration("move/delete")?.letter, "D");
    assert.equal(statusDecoration("edit-unresolved")?.letter, "!");
    assert.equal(statusDecoration("edit-unresolved")?.color, "gitDecoration.conflictingResourceForeground");
  });

  it("keeps the pending action when the same file is also shelved", () => {
    assert.deepEqual(
      decorationEntriesFromChangelists([
        { id: "default", files: [{ path: "/work/app.ts", action: "delete" }] },
        { id: "1842-shelved", files: [{ path: "/work/app.ts", action: "shelved" }] },
        { id: "untracked", files: [{ path: "/work/notes.txt", action: "untracked" }] },
      ]),
      [
        { path: "/work/app.ts", action: "delete" },
        { path: "/work/notes.txt", action: "untracked" },
      ],
    );
  });
});
