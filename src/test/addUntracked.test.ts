import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { P4Result, P4Runner } from "../p4/p4Cli";
import { readFileState } from "../services/fileActions";

function fakeP4(result: P4Result): P4Runner {
  return {
    async run(): Promise<P4Result> {
      return result;
    },
  };
}

describe("untracked file state", () => {
  it("classifies a local file that fstat does not know as untracked", async () => {
    const dir = mkdtempSync(join(tmpdir(), "p4-untracked-"));
    const file = join(dir, "notes.txt");
    writeFileSync(file, "draft\n");

    assert.equal(
      await readFileState(
        fakeP4({ code: 1, stdout: "", stderr: `${file} - no such file(s).\n` }),
        "ws",
        file,
      ),
      "untracked",
    );
  });

  it("keeps a missing local file unknown when fstat fails", async () => {
    assert.equal(
      await readFileState(
        fakeP4({ code: 1, stdout: "", stderr: "/work/missing.ts - no such file(s).\n" }),
        "ws",
        "/work/missing.ts",
      ),
      "unknown",
    );
  });

  it("classifies an unopened depot file even when fstat exits non-zero", async () => {
    assert.equal(
      await readFileState(
        fakeP4({
          code: 1,
          stdout:
            "... depotFile //depot/app.ts\n... clientFile /work/app.ts\n... path /work/app.ts\n... headRev 3\n... haveRev 3\n",
          stderr: "/work/app.ts - file(s) not opened on this client.\n",
        }),
        "ws",
        "/work/app.ts",
      ),
      "depot",
    );
  });

  it("still treats a connection failure as unknown", async () => {
    const dir = mkdtempSync(join(tmpdir(), "p4-untracked-"));
    const file = join(dir, "notes.txt");
    writeFileSync(file, "draft\n");

    assert.equal(
      await readFileState(
        fakeP4({ code: 1, stdout: "", stderr: "Connect to server failed" }),
        "ws",
        file,
      ),
      "unknown",
    );
  });
});
