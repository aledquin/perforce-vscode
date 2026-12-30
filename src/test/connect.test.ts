import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveP4Port } from "../p4/resolveP4Port";
import { ensureTicket } from "../p4/login";
import { redactP4Text, formatP4Log } from "../p4/p4Cli";
import type { P4Result, P4Runner } from "../p4/p4Cli";

class ScriptedP4 implements P4Runner {
  calls: { args: string[]; stdin?: string }[] = [];
  constructor(private readonly replies: Record<string, P4Result | (() => P4Result)>) {}

  async run(args: string[], options?: { stdin?: string }): Promise<P4Result> {
    this.calls.push({ args, stdin: options?.stdin });
    const key = args.join(" ");
    const reply = this.replies[key];
    if (!reply) {
      throw new Error(`unexpected p4 ${key}`);
    }
    return typeof reply === "function" ? reply() : reply;
  }
}

describe("resolveP4Port", () => {
  it("prefers the environment, then p4 set, then P4CONFIG", async () => {
    assert.equal(
      await resolveP4Port({
        envPort: "ssl:1666",
        p4SetOutput: "P4PORT=from-set",
        p4ConfigText: "P4PORT=from-config",
      }),
      "ssl:1666",
    );
    assert.equal(
      await resolveP4Port({
        envPort: "",
        p4SetOutput: "P4USER=alvaro\nP4PORT=ssl:from-set\n",
        p4ConfigText: "P4PORT=from-config",
      }),
      "ssl:from-set",
    );
    assert.equal(
      await resolveP4Port({
        envPort: undefined,
        p4SetOutput: "",
        p4ConfigText: "P4PORT=ssl:from-config\n",
      }),
      "ssl:from-config",
    );
  });
});

describe("ensureTicket", () => {
  it("does not prompt when p4 login -s reports a valid ticket", async () => {
    const p4 = new ScriptedP4({
      "login -s": { code: 0, stdout: "ok", stderr: "" },
    });
    const result = await ensureTicket(p4, async () => "unused");
    assert.equal(result.ok, true);
    assert.equal(p4.calls.length, 1);
  });

  it("prompts for a password and sends it on stdin when the ticket is missing", async () => {
    let loginAttempts = 0;
    const p4 = new ScriptedP4({
      "login -s": () => {
        loginAttempts += 1;
        return loginAttempts === 1
          ? { code: 1, stdout: "", stderr: "Your session has expired, please login again." }
          : { code: 0, stdout: "ok", stderr: "" };
      },
      login: { code: 0, stdout: "logged in", stderr: "" },
    });
    const result = await ensureTicket(p4, async () => "secret-password");
    assert.equal(result.ok, true);
    assert.deepEqual(p4.calls[1], { args: ["login"], stdin: "secret-password\n" });
  });

  it("returns a clear error when login is cancelled", async () => {
    const p4 = new ScriptedP4({
      "login -s": { code: 1, stdout: "", stderr: "no ticket" },
    });
    const result = await ensureTicket(p4, async () => undefined);
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.match(result.message, /ticket/i);
  });
});

describe("secret redaction", () => {
  it("omits passwords and tickets from logs", () => {
    const logged = formatP4Log(["login"], { stdin: "secret-password" });
    assert.equal(logged.includes("secret-password"), false);
    assert.match(logged, /p4 login/);
    const redacted = redactP4Text("password: hunter2 ticket: 1234567890ABCDEF1234567890ABCDEF");
    assert.equal(redacted.includes("hunter2"), false);
    assert.equal(redacted.includes("1234567890ABCDEF1234567890ABCDEF"), false);
  });
});
