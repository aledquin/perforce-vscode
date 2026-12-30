import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { discoverClients } from "../discovery/discoverClients";
import type { P4Result, P4Runner } from "../p4/p4Cli";

class FakeP4 implements P4Runner {
  constructor(private readonly replies: Record<string, P4Result>) {}

  async run(args: string[]): Promise<P4Result> {
    const key = args.join(" ");
    const reply = this.replies[key];
    if (!reply) {
      throw new Error(`unexpected p4 ${key}`);
    }
    return reply;
  }
}

describe("client discovery", () => {
  it("lists clients with p4 -ztag clients and keeps host matches", async () => {
    const p4 = new FakeP4({
      "-ztag clients": {
        code: 0,
        stderr: "",
        stdout: [
          "... client client-alpha",
          "... Host testhost",
          "... Root /workspace/alpha",
          "",
          "... client client-other",
          "... Host otherhost",
          "... Root /workspace/other",
          "",
        ].join("\n"),
      },
      "-ztag client -o client-alpha": {
        code: 0,
        stderr: "",
        stdout: [
          "... Client client-alpha",
          "... Host testhost",
          "... Root /workspace/alpha",
          "",
        ].join("\n"),
      },
      "-ztag client -o client-other": {
        code: 0,
        stderr: "",
        stdout: [
          "... Client client-other",
          "... Host otherhost",
          "... Root /workspace/other",
          "",
        ].join("\n"),
      },
    });

    const result = await discoverClients(p4, "testhost", "");
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.deepEqual(
      result.clients.map((client) => client.name),
      ["client-alpha"],
    );
    assert.deepEqual(result.clients[0].roots, ["/workspace/alpha"]);
  });

  it("matches a short client Host to a fully qualified hostname", async () => {
    const p4 = new FakeP4({
      "-ztag clients": {
        code: 0,
        stderr: "",
        stdout: ["... client client-alpha", "... Host testhost", "... Root /workspace/alpha", ""].join("\n"),
      },
      "-ztag client -o client-alpha": {
        code: 0,
        stderr: "",
        stdout: ["... Client client-alpha", "... Host testhost", "... Root /workspace/alpha", ""].join("\n"),
      },
    });

    const result = await discoverClients(p4, "testhost.example.com", "");
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.deepEqual(
      result.clients.map((client) => client.name),
      ["client-alpha"],
    );
  });
});
