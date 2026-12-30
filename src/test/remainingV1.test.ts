import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { resolveFallbackClient } from "../discovery/fallbackClient";
import { hostMatches } from "../discovery/discoverClients";
import type { P4Result, P4Runner } from "../p4/p4Cli";
import { CoalescedRefresh } from "../services/coalescedRefresh";
import { sync } from "../services/syncService";

describe("remaining v1 discovery fallback", () => {
  it("prefers P4CLIENT from the environment, then p4 set, then P4CONFIG, then the setting", () => {
    assert.equal(
      resolveFallbackClient({
        envClient: "env-client",
        p4SetOutput: "P4CLIENT=set-client\n",
        p4ConfigText: "P4CLIENT=config-client\n",
        settingsClient: "settings-client",
      }),
      "env-client",
    );
    assert.equal(
      resolveFallbackClient({
        p4SetOutput: "P4CLIENT=set-client\n",
        p4ConfigText: "P4CLIENT=config-client\n",
        settingsClient: "settings-client",
      }),
      "set-client",
    );
    assert.equal(
      resolveFallbackClient({
        p4ConfigText: "P4CLIENT=config-client\n",
        settingsClient: "settings-client",
      }),
      "config-client",
    );
    assert.equal(resolveFallbackClient({ settingsClient: "settings-client" }), "settings-client");
  });
});

describe("remaining v1 host match", () => {
  it("matches short hostnames and fully qualified names, and rejects a different short name", () => {
    assert.equal(hostMatches("build", "build.example.com"), true);
    assert.equal(hostMatches("build.example.com", "build"), true);
    assert.equal(hostMatches("build", "builder"), false);
  });
});

describe("remaining v1 menus", () => {
  it("shows Submit and Edit Description on the Default group", () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, "../../package.json"), "utf8")) as {
      contributes: { menus: Record<string, { command: string; when?: string }[]> };
    };
    const groups = manifest.contributes.menus["scm/resourceGroup/context"] ?? [];
    assert.ok(
      groups.some(
        (item) => item.command === "perforce.submit" && item.when?.includes("scmResourceGroupState == default"),
      ),
    );
    assert.ok(
      groups.some(
        (item) =>
          item.command === "perforce.editDescription" && item.when?.includes("scmResourceGroupState == default"),
      ),
    );
  });

  it("limits Explorer and editor Edit and Delete to unopened depot files", () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, "../../package.json"), "utf8")) as {
      contributes: { menus: Record<string, { command: string; when?: string }[]> };
    };
    for (const menu of ["perforce.explorer", "editor/title"]) {
      const items = manifest.contributes.menus[menu] ?? [];
      for (const command of ["perforce.edit", "perforce.delete"]) {
        const row = items.find((item) => item.command === command);
        assert.ok(row?.when?.includes("resourcePath in perforce.depotFiles"), `${menu} ${command}`);
        assert.equal(row?.when?.includes("perforce.untrackedFiles"), false);
      }
    }
  });
});

describe("remaining v1 maxresults split", () => {
  it("re-splits a flat folder into its files", async () => {
    const calls: string[] = [];
    const p4: P4Runner = {
      async run(args: string[], options?: { stdin?: string }): Promise<P4Result> {
        calls.push(options?.stdin ?? args.join(" "));
        if (options?.stdin === "/work/...\n") {
          return {
            code: 1,
            stdout: "",
            stderr: "Request too large (over 17500000); see 'p4 help maxresults'.\n",
          };
        }
        return { code: 0, stdout: "", stderr: "" };
      },
    };

    const result = await sync(p4, "workshop", ["/work/..."], async () => [
      { name: "a.ts", directory: false },
      { name: "b.ts", directory: false },
    ]);
    assert.equal(result.code, 0);
    assert.equal(calls[1], "/work/a.ts\n/work/b.ts\n");
  });

  it("splits a depot folder sync with p4 dirs and p4 files", async () => {
    const calls: string[] = [];
    const p4: P4Runner = {
      async run(args: string[], options?: { stdin?: string }): Promise<P4Result> {
        const key = args.join(" ");
        calls.push(options?.stdin ? `${key} ${options.stdin.trim()}` : key);
        if (options?.stdin === "//depot/app/...\n") {
          return {
            code: 1,
            stdout: "",
            stderr: "Request too large (over 17500000); see 'p4 help maxresults'.\n",
          };
        }
        if (key === "-ztag dirs //depot/app/*") {
          return { code: 0, stdout: "... dir //depot/app/lib\n", stderr: "" };
        }
        if (key === "-ztag files //depot/app/*") {
          return { code: 0, stdout: "... depotFile //depot/app/readme.md\n", stderr: "" };
        }
        return { code: 0, stdout: "", stderr: "" };
      },
    };

    const result = await sync(p4, "workshop", ["//depot/app/..."], async () => {
      throw new Error("depot sync must not list a local folder");
    });
    assert.equal(result.code, 0);
    assert.ok(calls.some((call) => call.includes("//depot/app/lib/...\n//depot/app/readme.md")));
  });
});

describe("remaining v1 coalesced refresh", () => {
  it("runs a refresh requested while the previous refresh is failing", async () => {
    let runs = 0;
    let release: (() => void) | undefined;
    const refresh = new CoalescedRefresh(async () => {
      runs += 1;
      if (runs === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        throw new Error("refresh failed");
      }
    });

    const first = refresh.request();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = refresh.request();
    release?.();
    await first.catch(() => undefined);
    await second.catch(() => undefined);
    const start = Date.now();
    while (runs < 2 && Date.now() - start < 1000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(runs, 2);
  });
});
