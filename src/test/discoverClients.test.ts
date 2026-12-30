import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { discoverClients } from "../discovery/discoverClients";
import type { ClientSpec } from "../p4/parseClients";

function spec(partial: Partial<ClientSpec> & Pick<ClientSpec, "client" | "root">): ClientSpec {
  return {
    owner: "alvaro",
    host: "",
    altRoots: [],
    view: [],
    description: "",
    ...partial,
  };
}

describe("discoverClients", () => {
  it("matches an Explorer folder to a client Root", () => {
    const matches = discoverClients({
      explorerPaths: ["/home/alvaro/alpha"],
      hostname: "linux-dev",
      clients: [spec({ client: "alpha", root: "/home/alvaro/alpha" })],
    });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].client, "alpha");
    assert.equal(matches[0].mappedFolder, "/home/alvaro/alpha");
  });

  it("matches an Explorer folder through AltRoots", () => {
    const matches = discoverClients({
      explorerPaths: ["/mnt/alpha/src"],
      hostname: "linux-dev",
      clients: [
        spec({
          client: "alpha",
          root: "/home/alvaro/alpha",
          altRoots: ["/mnt/alpha"],
        }),
      ],
    });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].clientRoot, "/mnt/alpha");
    assert.equal(matches[0].mappedFolder, "/mnt/alpha/src");
  });

  it("rejects a client whose Host does not match this machine", () => {
    const matches = discoverClients({
      explorerPaths: ["/home/alvaro/alpha"],
      hostname: "linux-dev",
      clients: [spec({ client: "alpha", root: "/home/alvaro/alpha", host: "other-host" })],
    });
    assert.deepEqual(matches, []);
  });

  it("maps a parent Explorer folder onto the client root subdirectory", () => {
    const matches = discoverClients({
      explorerPaths: ["/home/alvaro"],
      hostname: "linux-dev",
      clients: [spec({ client: "alpha", root: "/home/alvaro/alpha" })],
    });
    assert.equal(matches.length, 1);
    assert.equal(matches[0].mappedFolder, "/home/alvaro/alpha");
  });

  it("honors a restricted client view", () => {
    const matches = discoverClients({
      explorerPaths: ["/home/alvaro/alpha/docs"],
      hostname: "linux-dev",
      clients: [
        spec({
          client: "alpha",
          root: "/home/alvaro/alpha",
          view: ["//depot/src/... //alpha/src/..."],
        }),
      ],
    });
    assert.deepEqual(matches, []);
  });

  it("returns no matches when no client maps the Explorer folders", () => {
    const matches = discoverClients({
      explorerPaths: ["/tmp/unrelated"],
      hostname: "linux-dev",
      clients: [spec({ client: "alpha", root: "/home/alvaro/alpha" })],
    });
    assert.deepEqual(matches, []);
  });
});
