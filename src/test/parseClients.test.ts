import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseZtagClients } from "../p4/parseClients";

describe("p4 clients tagged output", () => {
  it("parses client name, Root, Host, and AltRoots from ztag records", () => {
    const stdout = [
      "... client client-alpha",
      "... Update 2024/01/02 03:04:05",
      "... Access 2024/01/02 03:04:05",
      "... Owner alice",
      "... Host linux-box",
      "... Description Created by alice.",
      "... Root /workspace/alpha",
      "... AltRoots /mnt/alpha",
      "",
      "... client client-beta",
      "... Update 2024/01/02 03:04:05",
      "... Access 2024/01/02 03:04:05",
      "... Owner alice",
      "... Host ",
      "... Description Created by alice.",
      "... Root /workspace/beta",
      "",
    ].join("\n");

    const clients = parseZtagClients(stdout);

    assert.equal(clients.length, 2);
    assert.deepEqual(clients[0], {
      name: "client-alpha",
      roots: ["/workspace/alpha", "/mnt/alpha"],
      host: "linux-box",
    });
    assert.deepEqual(clients[1], {
      name: "client-beta",
      roots: ["/workspace/beta"],
      host: "",
    });
  });

  it("returns an empty list for empty p4 clients output", () => {
    assert.deepEqual(parseZtagClients(""), []);
  });
});
