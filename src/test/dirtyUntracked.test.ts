import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { P4Result, P4Runner } from "../p4/p4Cli";
import { buildUntrackedArgs, parseStatusZtag } from "../p4/parseUntracked";
import type { ProviderAssignment } from "../discovery/assignProviders";
import { statusDecoration } from "../scm/statusDecoration";
import { loadClientWorkspace } from "../services/workspaceService";

describe("dirty depot files", () => {
  it("asks status for untracked files and edited files that are not opened", () => {
    assert.deepEqual(buildUntrackedArgs("/work/main"), [
      "-ztag",
      "status",
      "-a",
      "-e",
      "/work/main/...",
    ]);
  });

  it("keeps a depot file that changed without checkout as dirty", () => {
    const files = parseStatusZtag(
      [
        "... depotFile //depot/app.ts",
        "... clientFile /work/app.ts",
        "... path /work/app.ts",
        "... action edit",
        "",
        "... clientFile /work/notes.txt",
        "... path /work/notes.txt",
        "... action add",
        "",
      ].join("\n"),
    );
    assert.deepEqual(files, [
      { path: "/work/app.ts", action: "dirty" },
      { path: "/work/notes.txt", action: "untracked" },
    ]);
  });

  it("lists dirty files in the Untracked group", async () => {
    const assignment: ProviderAssignment = {
      clientName: "workshop",
      mappedPaths: ["/work"],
      rootUriPath: "/work",
    };
    const p4: P4Runner = {
      async run(args: string[]): Promise<P4Result> {
        const key = args.join(" ");
        if (key === "-ztag opened" || key.startsWith("-ztag changes")) {
          return { code: 0, stdout: "", stderr: "" };
        }
        if (key.startsWith("-ztag status")) {
          return {
            code: 0,
            stdout: [
              "... depotFile //depot/app.ts",
              "... path /work/app.ts",
              "... action edit",
              "",
              "... path /work/notes.txt",
              "... action add",
              "",
            ].join("\n"),
            stderr: "",
          };
        }
        throw new Error(`unexpected ${key}`);
      },
    };

    const workspace = await loadClientWorkspace(p4, assignment, ["/work"]);
    const untracked = workspace.changelists.find((group) => group.id === "untracked");
    assert.deepEqual(untracked?.files, [
      { path: "/work/app.ts", action: "dirty" },
      { path: "/work/notes.txt", action: "untracked" },
    ]);
    assert.deepEqual(workspace.untracked, ["/work/notes.txt"]);
  });

  it("marks a dirty file with a mustard M", () => {
    assert.equal(statusDecoration("dirty")?.letter, "M");
    assert.equal(statusDecoration("dirty")?.color, "gitDecoration.modifiedResourceForeground");
    assert.equal(statusDecoration("dirty")?.tooltip, "Modified, not opened");
  });

  it("offers Open Changes and Edit for a dirty file, and keeps Add for untracked files", () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, "../../package.json"), "utf8")) as {
      contributes: { menus: Record<string, { command: string; when?: string }[]> };
    };
    const menus = manifest.contributes.menus["scm/resourceState/context"] ?? [];
    const dirty = menus.filter((item) => item.when?.includes("scmResourceState == dirty"));
    const pendingOnly = menus.filter(
      (item) =>
        item.when?.includes("scmResourceState != untracked") &&
        item.when.includes("scmResourceState != dirty"),
    );

    assert.ok(menus.some((item) => item.command === "perforce.openDiff" && item.when?.includes("!= untracked")));
    assert.ok(dirty.some((item) => item.command === "perforce.edit"));
    assert.equal(dirty.some((item) => item.command === "perforce.add"), false);
    assert.ok(pendingOnly.some((item) => item.command === "perforce.move"));
    assert.ok(pendingOnly.some((item) => item.command === "perforce.shelve"));
    assert.ok(pendingOnly.some((item) => item.command === "perforce.revert"));
    assert.ok(pendingOnly.some((item) => item.command === "perforce.submit"));
  });
});
