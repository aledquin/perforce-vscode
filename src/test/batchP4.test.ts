import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { ProviderAssignment } from "../discovery/assignProviders";
import { P4Cli, type P4Result, type P4Runner } from "../p4/p4Cli";
import { fileCommand } from "../p4/p4Args";
import { isWriteCommand } from "../p4/writeQueue";
import { openFiles, readFileStates, revertFiles } from "../services/fileActions";
import { resolveArgs } from "../services/resolveService";
import { buildShelveArgs } from "../services/shelveService";
import { buildSyncArgs } from "../services/syncService";
import { loadClientWorkspace } from "../services/workspaceService";

type RecordedCall = {
  args: string[];
  stdin?: string;
};

class RecordingP4 implements P4Runner {
  calls: RecordedCall[] = [];
  inFlight = 0;
  maxInFlight = 0;

  constructor(
    private readonly handler: (args: string[], stdin?: string) => P4Result | Promise<P4Result>,
    private readonly delayMs = 0,
  ) {}

  async run(args: string[], options?: { stdin?: string }): Promise<P4Result> {
    this.calls.push({ args, stdin: options?.stdin });
    this.inFlight += 1;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      if (this.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.delayMs));
      }
      return await this.handler(args, options?.stdin);
    } finally {
      this.inFlight -= 1;
    }
  }
}

function assignment(): ProviderAssignment {
  return {
    clientName: "workshop",
    mappedPaths: ["/work"],
    rootUriPath: "/work",
  };
}

function fakeP4Binary(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), "p4-cli-"));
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

describe("p4 -x file arguments", () => {
  it("puts file paths on stdin and keeps the command on argv", () => {
    assert.deepEqual(fileCommand(["-ztag", "where"], ["//depot/a.ts", "//depot/b.ts"]), {
      args: ["-ztag", "-x", "-", "where"],
      stdin: "//depot/a.ts\n//depot/b.ts\n",
    });
    assert.deepEqual(fileCommand(["edit", "-c", "1842"], ["/work/a.ts"]), {
      args: ["-x", "-", "edit", "-c", "1842"],
      stdin: "/work/a.ts\n",
    });
  });

  it("treats -x commands as writes when the Perforce verb mutates the client", () => {
    assert.equal(isWriteCommand(["-x", "-", "edit", "-c", "1842"]), true);
    assert.equal(isWriteCommand(["-ztag", "-x", "-", "fstat"]), false);
    assert.equal(isWriteCommand(["-ztag", "-x", "-", "where"]), false);
  });

  it("maps every client-syntax opened path with one p4 -x where", async () => {
    const p4 = new RecordingP4((args, stdin) => {
      const key = args.join(" ");
      if (key === "-ztag opened") {
        return {
          code: 0,
          stdout: [
            "... depotFile //depot/a.ts",
            "... clientFile //workshop/a.ts",
            "... action edit",
            "... change default",
            "",
            "... depotFile //depot/b.ts",
            "... clientFile //workshop/b.ts",
            "... action edit",
            "... change default",
            "",
          ].join("\n"),
          stderr: "",
        };
      }
      if (key === "-ztag -x - where") {
        assert.equal(stdin, "//depot/a.ts\n//depot/b.ts\n");
        return {
          code: 0,
          stdout: [
            "... depotFile //depot/a.ts",
            "... clientFile //workshop/a.ts",
            "... path /work/a.ts",
            "",
            "... depotFile //depot/b.ts",
            "... clientFile //workshop/b.ts",
            "... path /work/b.ts",
            "",
          ].join("\n"),
          stderr: "",
        };
      }
      if (key.startsWith("-ztag changes") || key.startsWith("-ztag status")) {
        return { code: 0, stdout: "", stderr: "" };
      }
      throw new Error(`unexpected ${key}`);
    });

    const workspace = await loadClientWorkspace(p4, assignment(), ["/work"]);
    const defaults = workspace.changelists.find((group) => group.id === "default");
    assert.deepEqual(defaults?.files, [
      { path: "/work/a.ts", action: "edit" },
      { path: "/work/b.ts", action: "edit" },
    ]);
    assert.equal(p4.calls.filter((call) => call.args.includes("where")).length, 1);
  });

  it("reads Perforce state for many files with one p4 -x fstat", async () => {
    const dir = mkdtempSync(join(tmpdir(), "p4-fstat-"));
    const notes = join(dir, "notes.txt");
    writeFileSync(notes, "draft\n");
    const p4 = new RecordingP4((args, stdin) => {
      assert.deepEqual(args, ["-ztag", "-x", "-", "fstat"]);
      assert.equal(stdin, `/work/app.ts\n${notes}\n`);
      return {
        code: 1,
        stdout:
          "... depotFile //depot/app.ts\n... clientFile /work/app.ts\n... path /work/app.ts\n... headRev 3\n... haveRev 3\n",
        stderr: `${notes} - no such file(s).\n`,
      };
    });

    const states = await readFileStates(p4, "workshop", ["/work/app.ts", notes]);
    assert.equal(states.get("/work/app.ts"), "depot");
    assert.equal(states.get(notes), "untracked");
    assert.equal(p4.calls.length, 1);
  });

  it("opens, reverts, shelves, resolves, and syncs files through p4 -x", async () => {
    const p4 = new RecordingP4(() => ({ code: 0, stdout: "", stderr: "" }));
    await openFiles(p4, "workshop", "edit", ["/work/a.ts", "/work/b.ts"], "1842");
    await revertFiles(p4, "workshop", ["/work/a.ts", "/work/b.ts"]);

    assert.deepEqual(p4.calls[0], {
      args: ["-x", "-", "edit", "-c", "1842"],
      stdin: "/work/a.ts\n/work/b.ts\n",
    });
    assert.deepEqual(p4.calls[1], {
      args: ["-x", "-", "revert"],
      stdin: "/work/a.ts\n/work/b.ts\n",
    });
    assert.deepEqual(fileCommand(buildShelveArgs("1842", []), ["/work/a.ts", "/work/b.ts"]), {
      args: ["-x", "-", "shelve", "-c", "1842"],
      stdin: "/work/a.ts\n/work/b.ts\n",
    });
    assert.deepEqual(fileCommand(resolveArgs("yours", []), ["/work/a.ts"]), {
      args: ["-x", "-", "resolve", "-ay"],
      stdin: "/work/a.ts\n",
    });
    assert.deepEqual(fileCommand(buildSyncArgs(["/work/..."]), []), {
      args: ["sync", "/work/..."],
    });
  });
});

describe("background p4 commands and pids", () => {
  it("runs independent workspace queries at the same time", async () => {
    const p4 = new RecordingP4((args) => {
      const key = args.join(" ");
      if (key === "-ztag opened" || key.startsWith("-ztag changes") || key.startsWith("-ztag status")) {
        return { code: 0, stdout: "", stderr: "" };
      }
      throw new Error(`unexpected ${key}`);
    }, 40);

    await loadClientWorkspace(p4, assignment(), ["/work"]);
    assert.equal(p4.maxInFlight >= 3, true);
  });

  it("starts p4 in the background, tracks each pid, and overlaps read commands", async () => {
    const binary = fakeP4Binary("#!/bin/sh\nsleep 0.25\necho ok\n");
    const logs: string[] = [];
    const cli = new P4Cli(binary, 5_000, (line) => logs.push(line));

    const started = Date.now();
    const first = cli.run(["-ztag", "opened"], { client: "workshop" });
    const second = cli.run(["-ztag", "changes"], { client: "workshop" });
    await waitFor(() => cli.runningPids().length === 2);
    const pids = cli.runningPids();
    assert.equal(pids.length, 2);
    assert.equal(pids.every((pid) => Number.isInteger(pid) && pid > 0), true);
    assert.equal(new Set(pids).size, 2);
    assert.equal(logs.some((line) => line === `> pid ${pids[0]}` || line.includes(`pid ${pids[0]}`)), true);

    const results = await Promise.all([first, second]);
    const elapsed = Date.now() - started;
    assert.equal(results.every((result) => result.code === 0), true);
    assert.equal(elapsed < 450, true);
    assert.deepEqual(cli.runningPids(), []);
    cli.dispose();
  });

  it("keeps write commands for one client in order and forgets the pid when they exit", async () => {
    const binary = fakeP4Binary("#!/bin/sh\nsleep 0.2\necho ok\n");
    const cli = new P4Cli(binary, 5_000);
    const started = Date.now();
    const first = cli.run(["edit", "/work/a.ts"], { client: "workshop" });
    const second = cli.run(["edit", "/work/b.ts"], { client: "workshop" });
    await waitFor(() => cli.runningPids().length === 1);
    assert.equal(cli.runningPids().length, 1);
    await Promise.all([first, second]);
    assert.equal(Date.now() - started >= 350, true);
    assert.deepEqual(cli.runningPids(), []);
    cli.dispose();
  });

  it("kills tracked pids on dispose", async () => {
    const binary = fakeP4Binary("#!/bin/sh\nexec sleep 30\n");
    const cli = new P4Cli(binary, 10_000);
    const pending = cli.run(["-ztag", "opened"], { client: "workshop" });
    await waitFor(() => cli.runningPids().length === 1);
    const pid = cli.runningPids()[0];
    assert.ok(pid);
    cli.dispose();
    await pending;
    assert.deepEqual(cli.runningPids(), []);
    assert.throws(() => process.kill(pid, 0));
  });
});
