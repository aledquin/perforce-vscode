import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseClientsZtag } from "../p4/parseClients";

const TWO_CLIENTS = `... client alpha
... Update 2026/12/01 10:00:00
... Access 2026/12/29 09:00:00
... Owner alvaro
... Host linux-dev
... Description Alpha workspace
... Root /home/alvaro/alpha
... Options noallwrite noclobber
... AltRoots0 /mnt/alpha
... View0 //depot/alpha/... //alpha/alpha/...

... client beta
... Update 2026/12/02 11:00:00
... Access 2026/12/29 09:30:00
... Owner alvaro
... Host
... Description Beta workspace
... Root /home/alvaro/beta
... Options noallwrite noclobber
`;

describe("parseClientsZtag", () => {
  it("parses tagged client records including AltRoots, Host, and View", () => {
    const clients = parseClientsZtag(TWO_CLIENTS);
    assert.equal(clients.length, 2);
    assert.deepEqual(clients[0], {
      client: "alpha",
      owner: "alvaro",
      host: "linux-dev",
      root: "/home/alvaro/alpha",
      altRoots: ["/mnt/alpha"],
      view: ["//depot/alpha/... //alpha/alpha/..."],
      description: "Alpha workspace",
    });
    assert.equal(clients[1].client, "beta");
    assert.equal(clients[1].host, "");
    assert.deepEqual(clients[1].altRoots, []);
    assert.deepEqual(clients[1].view, []);
  });

  it("returns an empty list for empty tagged output", () => {
    assert.deepEqual(parseClientsZtag(""), []);
    assert.deepEqual(parseClientsZtag("\n\n"), []);
  });

  it("skips malformed records that have no client name", () => {
    const malformed = `... Owner alvaro
... Root /tmp/orphan

... client gamma
... Owner alvaro
... Root /home/alvaro/gamma
`;
    const clients = parseClientsZtag(malformed);
    assert.equal(clients.length, 1);
    assert.equal(clients[0].client, "gamma");
    assert.equal(clients[0].root, "/home/alvaro/gamma");
  });
});
