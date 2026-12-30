import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { ProviderAssignment } from "../discovery/assignProviders";
import { P4Cli, type P4Result, type P4Runner } from "../p4/p4Cli";
import { isRequestTooLarge } from "../p4/requestSize";
import { CoalescedRefresh } from "../services/coalescedRefresh";
import { syncMappedRoots } from "../services/syncService";
import { loadClientWorkspace } from "../services/workspaceService";

function fakeP4Binary(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), "p4-timeout-"));
  const file = join(dir, "fake-p4");
  writeFileSync(file, script);
  chmodSync(file, 0o755);
  return file;
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function assignment(): ProviderAssignment {
  return {
    clientName: "workshop",
    mappedPaths: ["/work"],
    rootUriPath: "/work",
  };
}

describe("request size errors", () => {
  it("recognizes Perforce maxresults and maxscanrows failures", () => {
    assert.equal(isRequestTooLarge("Request too large (over 17500000); see 'p4 help maxresults'."), true);
    assert.equal(isRequestTooLarge("Too many rows scanned (over 1000000); see 'p4 help maxscanrows'."), true);
    assert.equal(isRequestTooLarge("Connect to server failed"), false);
  });
});

describe("long-running p4 commands", () => {
  it("lets status and sync run past the short hung-command timeout", async () => {
    const binary = fakeP4Binary(
      ["#!/bin/sh", "sleep 0.2", "echo ok", ""].join("\n"),
    );
    const cli = new P4Cli(binary, 80, undefined, { longTimeoutMs: 1_000 });

    const status = await cli.run(["-ztag", "status", "-a", "-e", "/work/..."], { client: "workshop" });
    const sync = await cli.run(["-x", "-", "sync"], { client: "workshop", stdin: "/work/...\n" });

    assert.equal(status.code, 0);
    assert.equal(sync.code, 0);
    cli.dispose();
  });

  it("still times out a hung metadata command", async () => {
    const binary = fakeP4Binary(
      ["#!/usr/bin/env node", "setInterval(() => {}, 1000);", ""].join("\n"),
    );
    const cli = new P4Cli(binary, 80, undefined, { longTimeoutMs: 1_000 });
    const started = Date.now();
    await assert.rejects(() => cli.run(["-ztag", "opened"], { client: "workshop" }), /timed out/);
    assert.equal(Date.now() - started < 1_000, true);
    cli.dispose();
  });

  it("keeps a long command alive while it is still writing output", async () => {
    const binary = fakeP4Binary(
      [
        "#!/usr/bin/env node",
        "let n = 0;",
        "const timer = setInterval(() => {",
        "  process.stdout.write('tick\\n');",
        "  n += 1;",
        "  if (n === 6) {",
        "    clearInterval(timer);",
        "    process.exit(0);",
        "  }",
        "}, 40);",
        "",
      ].join("\n"),
    );
    const cli = new P4Cli(binary, 80, undefined, { longTimeoutMs: 120 });
    const result = await cli.run(["-ztag", "status", "-a", "-e", "/work/..."], { client: "workshop" });
    assert.equal(result.code, 0);
    assert.match(result.stdout, /tick/);
    cli.dispose();
  });

  it("kills a timed-out process that ignores SIGTERM", async () => {
    const binary = fakeP4Binary(
      [
        "#!/usr/bin/env node",
        "process.on('SIGTERM', () => {});",
        "setInterval(() => {}, 1000);",
        "",
      ].join("\n"),
    );
    const cli = new P4Cli(binary, 80, undefined, { killGraceMs: 60 });
    const pending = cli.run(["-ztag", "opened"], { client: "workshop" });
    await waitFor(() => cli.runningPids().length === 1);
    const pid = cli.runningPids()[0];
    assert.ok(pid);
    await assert.rejects(() => pending, /timed out/);
    assert.deepEqual(cli.runningPids(), []);
    assert.throws(() => process.kill(pid, 0));
    cli.dispose();
  });
});

describe("status maxresults split", () => {
  it("rescans immediate children when folder status exceeds the server limit", async () => {
    const statusCalls: string[] = [];
    const p4: P4Runner = {
      async run(args: string[]): Promise<P4Result> {
        const key = args.join(" ");
        if (key === "-ztag opened" || key.startsWith("-ztag changes")) {
          return { code: 0, stdout: "", stderr: "" };
        }
        if (key.startsWith("-ztag status")) {
          const target = args[args.length - 1] ?? "";
          statusCalls.push(target);
          if (target === "/work/...") {
            return {
              code: 1,
              stdout: "",
              stderr: "Request too large (over 17500000); see 'p4 help maxresults'.\n",
            };
          }
          if (target === "/work/src/...") {
            return {
              code: 0,
              stdout: "... path /work/src/app.ts\n... action untracked\n",
              stderr: "",
            };
          }
          if (target === "/work/notes.txt") {
            return {
              code: 0,
              stdout: "... path /work/notes.txt\n... action untracked\n",
              stderr: "",
            };
          }
        }
        throw new Error(`unexpected ${key}`);
      },
    };

    const workspace = await loadClientWorkspace(p4, assignment(), ["/work"], {
      listDir: async (folder) => {
        assert.equal(folder, "/work");
        return [
          { name: "src", directory: true },
          { name: "notes.txt", directory: false },
        ];
      },
    });

    assert.equal(statusCalls[0], "/work/...");
    assert.deepEqual(statusCalls.slice(1).sort(), ["/work/notes.txt", "/work/src/..."]);
    assert.deepEqual(workspace.untracked.sort(), ["/work/notes.txt", "/work/src/app.ts"]);
    assert.equal(workspace.warnings.some((warning) => /too large/i.test(warning)), false);
  });
});

describe("sync maxresults split", () => {
  it("syncs child paths when a folder sync exceeds the server limit", async () => {
    const calls: { args: string[]; stdin?: string }[] = [];
    const p4: P4Runner = {
      async run(args: string[], options?: { stdin?: string }): Promise<P4Result> {
        calls.push({ args, stdin: options?.stdin });
        if (options?.stdin === "/work/...\n") {
          return {
            code: 1,
            stdout: "",
            stderr: "Request too large (over 17500000); see 'p4 help maxresults'.\n",
          };
        }
        return { code: 0, stdout: "updated\n", stderr: "" };
      },
    };

    const result = await syncMappedRoots(p4, "workshop", ["/work"], async (folder) => {
      assert.equal(folder, "/work");
      return [
        { name: "src", directory: true },
        { name: "README.md", directory: false },
      ];
    });

    assert.equal(result.code, 0);
    assert.deepEqual(calls[0], { args: ["-x", "-", "sync"], stdin: "/work/...\n" });
    assert.deepEqual(calls[1], {
      args: ["-x", "-", "sync"],
      stdin: "/work/src/...\n/work/README.md\n",
    });
  });
});

describe("coalesced refresh", () => {
  it("runs one follow-up refresh instead of every queued request", async () => {
    let runs = 0;
    let release: (() => void) | undefined;
    const refresh = new CoalescedRefresh(async () => {
      runs += 1;
      if (runs === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
    });

    const first = refresh.request();
    await waitFor(() => runs === 1);
    const second = refresh.request();
    const third = refresh.request();
    release?.();
    await Promise.all([first, second, third]);
    assert.equal(runs, 2);
  });
});
