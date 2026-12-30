import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assignProviders, providerCovers } from "../scm/assignProviders";
import type { ClientMatch } from "../discovery/discoverClients";

function match(partial: Partial<ClientMatch> & Pick<ClientMatch, "client" | "mappedFolder">): ClientMatch {
  return {
    explorerPath: partial.mappedFolder,
    clientRoot: partial.mappedFolder,
    ...partial,
  };
}

describe("assignProviders", () => {
  it("creates one provider for a single Explorer root mapped to one client", () => {
    const providers = assignProviders([
      match({ client: "alpha", mappedFolder: "/home/alvaro/alpha" }),
    ]);
    assert.equal(providers.length, 1);
    assert.equal(providers[0].client, "alpha");
    assert.equal(providers[0].rootPath, "/home/alvaro/alpha");
    assert.deepEqual(providers[0].mappedFolders, ["/home/alvaro/alpha"]);
    assert.equal(providers[0].label, "Perforce: alpha");
  });

  it("maps sibling folders under one Explorer root to separate providers", () => {
    const providers = assignProviders([
      match({
        client: "alpha",
        explorerPath: "/home/alvaro/ws",
        mappedFolder: "/home/alvaro/ws/alpha",
        clientRoot: "/home/alvaro/ws/alpha",
      }),
      match({
        client: "beta",
        explorerPath: "/home/alvaro/ws",
        mappedFolder: "/home/alvaro/ws/beta",
        clientRoot: "/home/alvaro/ws/beta",
      }),
    ]);
    assert.equal(providers.length, 2);
    assert.deepEqual(
      providers.map((provider) => provider.client).sort(),
      ["alpha", "beta"],
    );
    assert.equal(providerCovers(providers[0], "/home/alvaro/ws/alpha/src/app.ts"), providers[0].client === "alpha");
    const alpha = providers.find((provider) => provider.client === "alpha");
    const beta = providers.find((provider) => provider.client === "beta");
    assert.ok(alpha);
    assert.ok(beta);
    assert.equal(providerCovers(alpha, "/home/alvaro/ws/alpha/src/app.ts"), true);
    assert.equal(providerCovers(alpha, "/home/alvaro/ws/beta/src/app.ts"), false);
    assert.equal(providerCovers(beta, "/home/alvaro/ws/beta/src/app.ts"), true);
    assert.equal(providerCovers(beta, "/home/alvaro/ws/alpha/src/app.ts"), false);
  });

  it("leaves files outside every client mapping unclaimed", () => {
    const providers = assignProviders([
      match({
        client: "alpha",
        explorerPath: "/home/alvaro/ws",
        mappedFolder: "/home/alvaro/ws/alpha",
        clientRoot: "/home/alvaro/ws/alpha",
      }),
    ]);
    assert.equal(providerCovers(providers[0], "/home/alvaro/ws/notes/todo.txt"), false);
  });

  it("keeps one provider when two Explorer folders map to the same client", () => {
    const providers = assignProviders([
      match({ client: "alpha", mappedFolder: "/home/alvaro/alpha/src" }),
      match({ client: "alpha", mappedFolder: "/home/alvaro/alpha/docs" }),
    ]);
    assert.equal(providers.length, 1);
    assert.equal(providers[0].client, "alpha");
    assert.deepEqual(providers[0].mappedFolders.sort(), [
      "/home/alvaro/alpha/docs",
      "/home/alvaro/alpha/src",
    ]);
    assert.equal(providers[0].rootPath, "/home/alvaro/alpha");
    assert.equal(providerCovers(providers[0], "/home/alvaro/alpha/src/app.ts"), true);
    assert.equal(providerCovers(providers[0], "/home/alvaro/alpha/docs/readme.md"), true);
    assert.equal(providerCovers(providers[0], "/home/alvaro/alpha/other/skip.ts"), false);
  });
});
