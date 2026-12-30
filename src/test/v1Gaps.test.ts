import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveP4Port } from "../p4/resolveP4Port";
import { parseCreatedChangelistNumber } from "../services/changelistService";
import { collectSelectedPaths } from "../services/selection";
import { needsRelogin, needsTrust } from "../p4/sessionErrors";
import { parseShelvedZtag } from "../p4/parseShelved";
import { loadClientWorkspace } from "../services/workspaceService";
import { WriteQueue } from "../p4/writeQueue";
import { HaveCache } from "../p4/haveCache";
import type { P4Result, P4Runner } from "../p4/p4Cli";
import type { ProviderAssignment } from "../discovery/assignProviders";

class ScriptedP4 implements P4Runner {
  calls: string[][] = [];
  constructor(private readonly handler: (args: string[]) => P4Result) {}
  async run(args: string[]): Promise<P4Result> {
    this.calls.push(args);
    return this.handler(args);
  }
}

describe("settings fallback for P4PORT", () => {
  it("uses the extension setting after environment, p4 set, and P4CONFIG", async () => {
    assert.equal(
      await resolveP4Port({
        envPort: "",
        p4SetOutput: "",
        p4ConfigText: "",
        settingsPort: "ssl:from-settings",
      }),
      "ssl:from-settings",
    );
  });
});

describe("created changelist numbers", () => {
  it("reads the number from p4 change -i output", () => {
    assert.equal(parseCreatedChangelistNumber("Change 1842 created.\n"), "1842");
  });
});

describe("multi-select paths", () => {
  it("collects every selected Explorer or Source Control file", () => {
    assert.deepEqual(
      collectSelectedPaths(
        { fsPath: "/work/a.ts" },
        [{ fsPath: "/work/a.ts" }, { fsPath: "/work/b.ts" }],
      ),
      ["/work/a.ts", "/work/b.ts"],
    );
    assert.deepEqual(
      collectSelectedPaths(
        { resourceUri: { fsPath: "/work/a.ts" } },
        [
          { resourceUri: { fsPath: "/work/a.ts" } },
          { resourceUri: { fsPath: "/work/c.ts" } },
        ],
      ),
      ["/work/a.ts", "/work/c.ts"],
    );
  });
});

describe("session errors", () => {
  it("detects an expired ticket and an SSL trust prompt", () => {
    assert.equal(needsRelogin("Your session has expired, please login again."), true);
    assert.equal(needsTrust("The authenticity of 'ssl:1666' can't be established."), true);
  });
});

describe("shelved files", () => {
  it("keeps client paths for shelved files", () => {
    const files = parseShelvedZtag(
      [
        "... depotFile0 //depot/app.ts",
        "... clientFile0 /work/app.ts",
        "... action0 edit",
        "",
      ].join("\n"),
    );
    assert.deepEqual(files, [{ path: "/work/app.ts", depotFile: "//depot/app.ts", action: "edit" }]);
  });
});

describe("workspace shelves", () => {
  it("lists default and numbered shelves as sibling groups with client paths", async () => {
    const assignment: ProviderAssignment = {
      clientName: "ws",
      mappedPaths: ["/work"],
      rootUriPath: "/work",
    };
    const p4 = new ScriptedP4((args) => {
      const key = args.join(" ");
      if (key === "-ztag opened") {
        return { code: 0, stdout: "", stderr: "" };
      }
      if (key.startsWith("-ztag changes -s pending")) {
        return {
          code: 0,
          stdout: "... change 1842\n... desc Fix login\n... status pending\n",
          stderr: "",
        };
      }
      if (key.startsWith("-ztag status")) {
        return { code: 0, stdout: "", stderr: "" };
      }
      if (key.startsWith("-ztag changes -s shelved")) {
        return {
          code: 0,
          stdout: "... change 1842\n... desc Fix login\n... status pending\n",
          stderr: "",
        };
      }
      if (key === "-ztag describe -S -s 1842") {
        return {
          code: 0,
          stdout: "... depotFile0 //depot/app.ts\n... action0 edit\n",
          stderr: "",
        };
      }
      if (key === "-ztag where //depot/app.ts") {
        return {
          code: 0,
          stdout: "... depotFile //depot/app.ts\n... clientFile /work/app.ts\n... path /work/app.ts\n",
          stderr: "",
        };
      }
      throw new Error(`unexpected ${key}`);
    });

    const workspace = await loadClientWorkspace(p4, assignment, ["/work"]);
    const shelved = workspace.changelists.find((group) => group.id === "1842-shelved");
    assert.ok(shelved);
    assert.deepEqual(shelved?.files, [{ path: "/work/app.ts", action: "shelved" }]);
  });
});

describe("write queue", () => {
  it("runs write commands for one client one at a time", async () => {
    const queue = new WriteQueue();
    const order: number[] = [];
    const first = queue.enqueue("ws", async () => {
      order.push(1);
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push(2);
    });
    const second = queue.enqueue("ws", async () => {
      order.push(3);
    });
    await Promise.all([first, second]);
    assert.deepEqual(order, [1, 2, 3]);
  });
});

describe("have cache", () => {
  it("returns cached have-revision content until refresh clears it", async () => {
    const cache = new HaveCache();
    let loads = 0;
    const load = async () => {
      loads += 1;
      return "have-body";
    };
    assert.equal(await cache.get("/work/app.ts", "have", load), "have-body");
    assert.equal(await cache.get("/work/app.ts", "have", load), "have-body");
    assert.equal(loads, 1);
    cache.clear();
    assert.equal(await cache.get("/work/app.ts", "have", load), "have-body");
    assert.equal(loads, 2);
  });
});
