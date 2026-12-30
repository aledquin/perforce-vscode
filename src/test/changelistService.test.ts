import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseOpenedZtag, parsePendingChangesZtag } from "../p4/parseOpened";
import { buildUntrackedArgs, parseUntrackedZtag } from "../p4/parseUntracked";
import {
  canSubmitChangelist,
  stripFilesFromChangeSpec,
  replaceDescription,
  descriptionEditToSave,
} from "../services/changelistService";
import { buildSyncArgs } from "../services/syncService";
import { resolveArgs } from "../services/resolveService";

describe("opened and pending parsers", () => {
  it("parses opened files with action, changelist, and unresolved state", () => {
    const files = parseOpenedZtag(
      [
        "... depotFile //depot/app.ts",
        "... clientFile /work/app.ts",
        "... action edit",
        "... change default",
        "",
        "... depotFile //depot/session.ts",
        "... clientFile /work/session.ts",
        "... action edit",
        "... change 1842",
        "... unresolved",
        "",
      ].join("\n"),
    );
    assert.equal(files.length, 2);
    assert.equal(files[0].change, "default");
    assert.equal(files[1].unresolved, true);
  });

  it("parses pending changelist numbers and descriptions", () => {
    const changes = parsePendingChangesZtag(
      [
        "... change 1842",
        "... desc Fix login",
        "... status pending",
        "",
      ].join("\n"),
    );
    assert.deepEqual(changes, [{ id: "1842", description: "Fix login" }]);
  });

  it("keeps every line of a pending changelist description", () => {
    const changes = parsePendingChangesZtag(
      [
        "... change 1842",
        "... desc Fix login",
        "\tMore detail",
        "... status pending",
        "",
      ].join("\n"),
    );
    assert.deepEqual(changes, [{ id: "1842", description: "Fix login\nMore detail" }]);
  });
});

describe("untracked", () => {
  it("scopes status to the open folder and parses local-only files", () => {
    assert.deepEqual(buildUntrackedArgs("/work/main"), [
      "-ztag",
      "status",
      "-a",
      "-e",
      "/work/main/...",
    ]);
    const files = parseUntrackedZtag(
      [
        "... clientFile /work/main/notes/todo.txt",
        "... action untracked",
        "",
      ].join("\n"),
    );
    assert.deepEqual(files, ["/work/main/notes/todo.txt"]);
  });
});

describe("submit and changelist specs", () => {
  it("blocks submit for empty description, empty files, or unresolved files", () => {
    assert.equal(canSubmitChangelist({ description: "", files: ["/a"], unresolved: false }).ok, false);
    assert.equal(canSubmitChangelist({ description: "msg", files: [], unresolved: false }).ok, false);
    assert.equal(canSubmitChangelist({ description: "msg", files: ["/a"], unresolved: true }).ok, false);
    assert.equal(canSubmitChangelist({ description: "msg", files: ["/a"], unresolved: false }).ok, true);
  });

  it("creates a numbered changelist spec without sweeping default files", () => {
    const spec = [
      "Change:\tnew",
      "Description:",
      "\t<enter description here>",
      "Files:",
      "\t//depot/app.ts\t# edit",
      "",
    ].join("\n");
    const stripped = stripFilesFromChangeSpec(spec);
    assert.equal(stripped.includes("Files:"), false);
    assert.equal(stripped.includes("//depot/app.ts"), false);
  });

  it("does not rewrite a changelist description that the user left unchanged", () => {
    assert.equal(descriptionEditToSave("Fix login\nMore detail", "Fix login\nMore detail"), undefined);
    assert.equal(descriptionEditToSave("Fix login\nMore detail\n", "Fix login\nMore detail"), undefined);
    assert.equal(descriptionEditToSave("Fix login and sessions", "Fix login\nMore detail"), "Fix login and sessions");
  });

  it("replaces only the Description field when saving a spec", () => {
    const spec = "Change:\t1842\nDescription:\n\told\nFiles:\n\t//depot/a\t# edit\n";
    const next = replaceDescription(spec, "Fix login");
    assert.match(next, /Fix login/);
    assert.match(next, /\/\/depot\/a/);
    assert.equal(next.includes("\told"), false);
  });
});

describe("sync and resolve commands", () => {
  it("refuses a bare sync and always includes explicit paths", () => {
    assert.throws(() => buildSyncArgs([]), /explicit path/i);
    assert.deepEqual(buildSyncArgs(["/work/main/..."]), ["sync", "/work/main/..."]);
  });

  it("uses non-interactive resolve flags", () => {
    assert.deepEqual(resolveArgs("yours", ["/work/a.ts"]), ["resolve", "-ay", "/work/a.ts"]);
    assert.deepEqual(resolveArgs("theirs", ["/work/a.ts"]), ["resolve", "-at", "/work/a.ts"]);
    assert.deepEqual(resolveArgs("merge", ["/work/a.ts"]), ["resolve", "-am", "/work/a.ts"]);
  });
});
