import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { formatP4Log, formatP4Result } from "../p4/p4Cli";

describe("Perforce command output", () => {
  it("writes each command as a visible p4 line", () => {
    assert.equal(
      formatP4Log(["-c", "workshop", "-ztag", "status", "-a", "-e", "/work/my files/..."]),
      "> p4 -c workshop -ztag status -a -e '/work/my files/...'",
    );
  });

  it("does not write a login password that was passed on stdin", () => {
    const logged = formatP4Log(["login"], { stdin: "secret-password" });
    assert.equal(logged, "> p4 login");
    assert.equal(logged.includes("secret-password"), false);
  });

  it("writes the exit code and redacts secrets from a failed command", () => {
    assert.deepEqual(formatP4Result({ code: 0, stdout: "ok", stderr: "" }), ["> exit 0"]);
    assert.deepEqual(
      formatP4Result({
        code: 1,
        stdout: "",
        stderr: "password: hunter2\nticket: 1234567890ABCDEF1234567890ABCDEF\n",
      }),
      ["> exit 1", "password: ***", "ticket: ***"],
    );
  });

  it("opens the Perforce output channel and offers a command to show it", () => {
    const extension = readFileSync(join(__dirname, "../../src/extension.ts"), "utf8");
    const manifest = JSON.parse(readFileSync(join(__dirname, "../../package.json"), "utf8")) as {
      contributes: { commands: { command: string }[] };
    };
    assert.match(extension, /output\.show\(true\)/);
    assert.match(extension, /perforce\.showOutput/);
    assert.ok(manifest.contributes.commands.some((item) => item.command === "perforce.showOutput"));
  });
});
