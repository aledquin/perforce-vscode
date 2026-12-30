import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { assignProviders } from "../discovery/assignProviders";
import { P4Cli, type P4Result, type P4Runner } from "../p4/p4Cli";
import {
  descriptionFromSpec,
  replaceDescription,
} from "../services/changelistService";
import { readFileStates } from "../services/fileActions";
import {
  ProviderRegistry,
  type ResourceGroupHandle,
  type ScmApi,
  type SourceControlHandle,
} from "../scm/providerRegistry";

class RecordingP4 implements P4Runner {
  constructor(private readonly handler: (args: string[], stdin?: string) => P4Result) {}

  async run(args: string[], options?: { stdin?: string }): Promise<P4Result> {
    return this.handler(args, options?.stdin);
  }
}

class FakeSourceControl implements SourceControlHandle {
  groups: ResourceGroupHandle[] = [];

  constructor(
    readonly id: string,
    public label: string,
    readonly rootUriPath: string,
  ) {}

  createResourceGroup(id: string, label: string): ResourceGroupHandle {
    const group: ResourceGroupHandle = { id, label, resourceStates: [] };
    this.groups.push(group);
    return group;
  }

  dispose(): void {}
}

class FakeScm implements ScmApi {
  createSourceControl(id: string, label: string, rootUriPath: string): SourceControlHandle {
    return new FakeSourceControl(id, label, rootUriPath);
  }
}

function fakeP4Binary(script: string): string {
  const dir = mkdtempSync(join(tmpdir(), "p4-gap-"));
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

describe("batched fstat matching", () => {
  it("classifies depot files when fstat returns client syntax and no local path", async () => {
    const p4 = new RecordingP4((args, stdin) => {
      assert.deepEqual(args, ["-ztag", "-x", "-", "fstat"]);
      assert.equal(stdin, "/work/a.ts\n/work/b.ts\n");
      return {
        code: 0,
        stdout: [
          "... depotFile //depot/a.ts",
          "... clientFile //workshop/a.ts",
          "... headRev 3",
          "... haveRev 3",
          "",
          "... depotFile //depot/b.ts",
          "... clientFile //workshop/b.ts",
          "... headRev 1",
          "... haveRev 1",
          "",
        ].join("\n"),
        stderr: "",
      };
    });

    const states = await readFileStates(p4, "workshop", ["/work/a.ts", "/work/b.ts"]);
    assert.equal(states.get("/work/a.ts"), "depot");
    assert.equal(states.get("/work/b.ts"), "depot");
  });

  it("keeps a missing file untracked when the other batched record has only client syntax", async () => {
    const dir = mkdtempSync(join(tmpdir(), "p4-fstat-gap-"));
    const notes = join(dir, "notes.txt");
    writeFileSync(notes, "draft\n");
    const p4 = new RecordingP4(() => ({
      code: 1,
      stdout: [
        "... depotFile //depot/app.ts",
        "... clientFile //workshop/app.ts",
        "... headRev 3",
        "... haveRev 3",
        "",
      ].join("\n"),
      stderr: `${notes} - no such file(s).\n`,
    }));

    const states = await readFileStates(p4, "workshop", ["/work/app.ts", notes]);
    assert.equal(states.get("/work/app.ts"), "depot");
    assert.equal(states.get(notes), "untracked");
  });
});

describe("Open for Delete menus", () => {
  it("offers Open for Delete on dirty SCM files and the editor title", () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, "../../package.json"), "utf8")) as {
      contributes: { menus: Record<string, { command: string; when?: string }[]> };
    };
    const scm = manifest.contributes.menus["scm/resourceState/context"] ?? [];
    const editor = manifest.contributes.menus["editor/title"] ?? [];

    assert.ok(
      scm.some(
        (item) =>
          item.command === "perforce.delete" && item.when?.includes("scmResourceState == dirty"),
      ),
    );
    assert.ok(editor.some((item) => item.command === "perforce.delete"));
  });
});

describe("multi-client group targeting", () => {
  it("maps an empty Default group to the client that owns that group", () => {
    const registry = new ProviderRegistry(new FakeScm());
    registry.sync(
      assignProviders(
        ["/workspace"],
        [
          { name: "client-alpha", roots: ["/workspace/alpha"] },
          { name: "client-beta", roots: ["/workspace/beta"] },
        ],
      ),
    );
    registry.applyChangelists("client-alpha", [
      { id: "default", description: "Default", files: [] },
    ]);
    registry.applyChangelists("client-beta", [
      { id: "default", description: "Default", files: [] },
    ]);

    const betaDefault = registry.providerForClient("client-beta")?.groups.find((group) => group.id === "default");
    assert.ok(betaDefault);
    assert.equal(registry.clientForGroup(betaDefault), "client-beta");
  });
});

describe("numbered changelist descriptions", () => {
  it("reads and writes a multiline description without flattening it", () => {
    const spec = [
      "Change:\t1842",
      "",
      "Description:",
      "\tFix login",
      "\t",
      "\tKeep the ticket prompt.",
      "",
      "Files:",
      "\t//depot/app.ts\t# edit",
      "",
    ].join("\n");

    assert.equal(descriptionFromSpec(spec), "Fix login\n\nKeep the ticket prompt.");
    const saved = replaceDescription(spec, "Fix login\n\nKeep the ticket prompt.");
    assert.match(saved, /\tFix login\n\t\n\tKeep the ticket prompt\./);
  });
});

describe("p4 process lifetime", () => {
  it("holds the next write until a timed-out command has exited", async () => {
    const binary = fakeP4Binary(
      [
        "#!/usr/bin/env node",
        "const slow = process.argv.some((arg) => arg.includes('a.ts'));",
        "if (!slow) {",
        "  process.stdout.write('ok\\n');",
        "  process.exit(0);",
        "}",
        "process.on('SIGTERM', () => setTimeout(() => process.exit(0), 250));",
        "setTimeout(() => process.exit(0), 5000);",
        "",
      ].join("\n"),
    );
    const cli = new P4Cli(binary, 80);
    const order: string[] = [];
    const first = cli.run(["edit", "/work/a.ts"], { client: "workshop" }).then(
      () => {
        order.push("first-done");
        return undefined;
      },
      (error: unknown) => {
        order.push("first-done");
        return error;
      },
    );
    await waitFor(() => cli.runningPids().length === 1);
    const second = cli.run(["edit", "/work/b.ts"], { client: "workshop" }).then(() => {
      order.push("second-done");
    });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(cli.runningPids().length, 1);
    const firstError = await first;
    assert.match(String(firstError), /timed out/);
    await second;
    assert.deepEqual(order, ["first-done", "second-done"]);
    assert.deepEqual(cli.runningPids(), []);
    cli.dispose();
  });

  it("does not crash when p4 closes stdin before the file list is written", async () => {
    const binary = fakeP4Binary("#!/bin/sh\nexec 0<&-\necho closed\n");
    const cli = new P4Cli(binary, 5_000);
    const result = await cli.run(["-x", "-", "fstat"], {
      client: "workshop",
      stdin: `${"x".repeat(200_000)}\n`,
    });
    assert.equal(result.stdout.includes("closed"), true);
    cli.dispose();
  });
});

describe("refresh relogin path", () => {
  it("loads discovery and each workspace through the ticket-retry runner", () => {
    const source = readFileSync(join(__dirname, "../../src/extension.ts"), "utf8");
    assert.match(source, /discoverClients\(sessionP4\(\)/);
    assert.match(source, /loadClientWorkspace\(sessionP4\(\)/);
  });
});
