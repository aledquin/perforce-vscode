import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseZtagRecords } from "../p4/parseClients";
import { parseOpenedZtag, parsePendingChangesZtag } from "../p4/parseOpened";
import { parseUntrackedZtag } from "../p4/parseUntracked";
import { loadClientWorkspace } from "../services/workspaceService";
import type { P4Result, P4Runner } from "../p4/p4Cli";
import type { ProviderAssignment } from "../discovery/assignProviders";

describe("ztag records with a client field", () => {
  it("keeps pending changelist fields together when client appears before desc", () => {
    const records = parseZtagRecords(
      [
        "... change 1842",
        "... user alvaro",
        "... client workshop",
        "... status pending",
        "... desc Fix login",
        "",
      ].join("\n"),
    );
    assert.equal(records.length, 1);
    assert.equal(records[0]?.change?.[0], "1842");
    assert.equal(records[0]?.desc?.[0], "Fix login");
    assert.deepEqual(parsePendingChangesZtag(
      [
        "... change 1842",
        "... user alvaro",
        "... client workshop",
        "... status pending",
        "... desc Fix login",
        "",
      ].join("\n"),
    ), [{ id: "1842", description: "Fix login" }]);
  });

  it("starts a new client record only when a second client name appears", () => {
    const records = parseZtagRecords(
      [
        "... client client-alpha",
        "... Root /workspace/alpha",
        "... client client-beta",
        "... Root /workspace/beta",
        "",
      ].join("\n"),
    );
    assert.equal(records.length, 2);
    assert.equal(records[0]?.client?.[0], "client-alpha");
    assert.equal(records[1]?.client?.[0], "client-beta");
  });
});

describe("local paths from p4 ztag", () => {
  it("prefers the filesystem path over client syntax", () => {
    const files = parseOpenedZtag(
      [
        "... depotFile //depot/app.ts",
        "... clientFile //workshop/app.ts",
        "... path /work/app.ts",
        "... action edit",
        "... change default",
        "... client workshop",
        "",
      ].join("\n"),
    );
    assert.equal(files[0]?.clientFile, "/work/app.ts");
  });

  it("prefers the filesystem path for untracked files", () => {
    assert.deepEqual(
      parseUntrackedZtag(
        [
          "... clientFile //workshop/notes.txt",
          "... path /work/notes.txt",
          "... action untracked",
          "",
        ].join("\n"),
      ),
      ["/work/notes.txt"],
    );
  });
});

describe("workspace load", () => {
  it("lists opened files and pending changelists from realistic ztag output", async () => {
    const assignment: ProviderAssignment = {
      clientName: "workshop",
      mappedPaths: ["/work"],
      rootUriPath: "/work",
    };
    const p4: P4Runner = {
      async run(args: string[]): Promise<P4Result> {
        const key = args.join(" ");
        if (key === "-ztag opened") {
          return {
            code: 0,
            stdout: [
              "... depotFile //depot/app.ts",
              "... clientFile //workshop/app.ts",
              "... path /work/app.ts",
              "... action edit",
              "... change default",
              "... client workshop",
              "",
            ].join("\n"),
            stderr: "",
          };
        }
        if (key.startsWith("-ztag changes -s pending")) {
          return {
            code: 0,
            stdout: [
              "... change 1842",
              "... user alvaro",
              "... client workshop",
              "... status pending",
              "... desc Fix login",
              "",
            ].join("\n"),
            stderr: "",
          };
        }
        if (key.startsWith("-ztag status")) {
          return { code: 0, stdout: "", stderr: "" };
        }
        if (key.startsWith("-ztag changes -s shelved")) {
          return { code: 0, stdout: "", stderr: "" };
        }
        throw new Error(`unexpected ${key}`);
      },
    };

    const workspace = await loadClientWorkspace(p4, assignment, ["/work"]);
    const defaults = workspace.changelists.find((group) => group.id === "default");
    const numbered = workspace.changelists.find((group) => group.id === "1842");
    assert.deepEqual(defaults?.files, [{ path: "/work/app.ts", action: "edit" }]);
    assert.equal(numbered?.description, "Fix login");
  });

  it("maps client-syntax opened paths through p4 where", async () => {
    const assignment: ProviderAssignment = {
      clientName: "workshop",
      mappedPaths: ["/work"],
      rootUriPath: "/work",
    };
    const p4: P4Runner = {
      async run(args: string[]): Promise<P4Result> {
        const key = args.join(" ");
        if (key === "-ztag opened") {
          return {
            code: 0,
            stdout: [
              "... depotFile //depot/app.ts",
              "... clientFile //workshop/app.ts",
              "... action edit",
              "... change default",
              "... client workshop",
              "",
            ].join("\n"),
            stderr: "",
          };
        }
        if (key === "-ztag where //depot/app.ts") {
          return {
            code: 0,
            stdout: "... depotFile //depot/app.ts\n... clientFile //workshop/app.ts\n... path /work/app.ts\n",
            stderr: "",
          };
        }
        if (key.startsWith("-ztag changes") || key.startsWith("-ztag status")) {
          return { code: 0, stdout: "", stderr: "" };
        }
        throw new Error(`unexpected ${key}`);
      },
    };

    const workspace = await loadClientWorkspace(p4, assignment, ["/work"]);
    const defaults = workspace.changelists.find((group) => group.id === "default");
    assert.deepEqual(defaults?.files, [{ path: "/work/app.ts", action: "edit" }]);
  });

  it("still lists opened files when untracked status fails", async () => {
    const assignment: ProviderAssignment = {
      clientName: "workshop",
      mappedPaths: ["/work"],
      rootUriPath: "/work",
    };
    const p4: P4Runner = {
      async run(args: string[]): Promise<P4Result> {
        const key = args.join(" ");
        if (key === "-ztag opened") {
          return {
            code: 0,
            stdout: "... depotFile //depot/app.ts\n... path /work/app.ts\n... action edit\n... change default\n",
            stderr: "",
          };
        }
        if (key.startsWith("-ztag changes -s pending")) {
          return {
            code: 0,
            stdout: "... change 1842\n... client workshop\n... desc Fix login\n",
            stderr: "",
          };
        }
        if (key.startsWith("-ztag status")) {
          throw new Error("p4 -c workshop -ztag status -a /work/... timed out");
        }
        if (key.startsWith("-ztag changes -s shelved")) {
          return { code: 0, stdout: "", stderr: "" };
        }
        throw new Error(`unexpected ${key}`);
      },
    };

    const workspace = await loadClientWorkspace(p4, assignment, ["/work"]);
    const defaults = workspace.changelists.find((group) => group.id === "default");
    const numbered = workspace.changelists.find((group) => group.id === "1842");
    assert.deepEqual(defaults?.files, [{ path: "/work/app.ts", action: "edit" }]);
    assert.equal(numbered?.description, "Fix login");
    assert.equal(workspace.warnings.length > 0, true);
  });

  it("still lists numbered opened files when pending changelist listing fails", async () => {
    const assignment: ProviderAssignment = {
      clientName: "workshop",
      mappedPaths: ["/work"],
      rootUriPath: "/work",
    };
    const p4: P4Runner = {
      async run(args: string[]): Promise<P4Result> {
        const key = args.join(" ");
        if (key === "-ztag opened") {
          return {
            code: 0,
            stdout: [
              "... depotFile //depot/app.ts",
              "... path /work/app.ts",
              "... action edit",
              "... change 1842",
              "... client workshop",
              "",
            ].join("\n"),
            stderr: "",
          };
        }
        if (key.startsWith("-ztag changes -s pending")) {
          return { code: 1, stdout: "", stderr: "p4 changes failed" };
        }
        if (key.startsWith("-ztag status") || key.startsWith("-ztag changes -s shelved")) {
          return { code: 0, stdout: "", stderr: "" };
        }
        throw new Error(`unexpected ${key}`);
      },
    };

    const workspace = await loadClientWorkspace(p4, assignment, ["/work"]);
    const numbered = workspace.changelists.find((group) => group.id === "1842");
    assert.deepEqual(numbered?.files, [{ path: "/work/app.ts", action: "edit" }]);
    assert.equal(workspace.warnings.length > 0, true);
  });
});
