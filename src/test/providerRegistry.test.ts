import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assignProviders } from "../scm/assignProviders";
import { registerProviders } from "../scm/providerRegistry";
import type { ClientMatch } from "../discovery/discoverClients";

function match(client: string, mappedFolder: string, clientRoot = mappedFolder): ClientMatch {
  return {
    client,
    explorerPath: mappedFolder,
    mappedFolder,
    clientRoot,
  };
}

describe("registerProviders", () => {
  it("registers providers whose mapped folders do not overlap", () => {
    const result = registerProviders(
      assignProviders([
        match("alpha", "/home/alvaro/ws/alpha"),
        match("beta", "/home/alvaro/ws/beta"),
      ]),
    );
    assert.equal(result.accepted.length, 2);
    assert.deepEqual(result.refused, []);
  });

  it("refuses two clients that claim the same path", () => {
    const result = registerProviders(
      assignProviders([
        match("alpha", "/home/alvaro/shared"),
        match("beta", "/home/alvaro/shared"),
      ]),
    );
    assert.deepEqual(result.accepted, []);
    assert.equal(result.refused.length, 2);
    assert.match(result.refused[0].reason, /overlap/i);
  });

  it("refuses nested client roots on the same path", () => {
    const result = registerProviders(
      assignProviders([
        match("outer", "/home/alvaro/ws"),
        match("inner", "/home/alvaro/ws/nested"),
      ]),
    );
    assert.deepEqual(result.accepted, []);
    assert.equal(result.refused.length, 2);
    assert.match(result.refused[0].reason, /overlap/i);
  });

  it("refuses an AltRoot collision with another client's Root", () => {
    const result = registerProviders(
      assignProviders([
        match("alpha", "/mnt/shared", "/mnt/shared"),
        match("beta", "/mnt/shared", "/home/alvaro/beta"),
      ]),
    );
    assert.deepEqual(result.accepted, []);
    assert.equal(result.refused.length, 2);
    assert.match(result.refused[0].reason, /overlap/i);
  });
});
