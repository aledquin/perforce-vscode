import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveP4Port } from "../p4/resolveP4Port";

describe("resolveP4Port", () => {
  it("prefers P4PORT from the environment", async () => {
    const port = await resolveP4Port({
      env: { P4PORT: "ssl:1666" },
      readP4Set: async () => "P4PORT=from-set",
      readP4Config: async () => "P4PORT=from-config",
    });
    assert.equal(port, "ssl:1666");
  });

  it("falls back to p4 set, then P4CONFIG", async () => {
    const fromSet = await resolveP4Port({
      env: {},
      readP4Set: async () => "P4PORT=ssl:from-set\nP4USER=alvaro\n",
      readP4Config: async () => "P4PORT=from-config",
    });
    assert.equal(fromSet, "ssl:from-set");

    const fromConfig = await resolveP4Port({
      env: {},
      readP4Set: async () => "P4USER=alvaro\n",
      readP4Config: async () => "P4PORT=ssl:from-config\n",
    });
    assert.equal(fromConfig, "ssl:from-config");
  });

  it("returns undefined when no server address is configured", async () => {
    const port = await resolveP4Port({
      env: {},
      readP4Set: async () => "",
      readP4Config: async () => undefined,
    });
    assert.equal(port, undefined);
  });
});
