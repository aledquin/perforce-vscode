import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseClientForm } from "../p4/parseClients";

describe("parseClientForm", () => {
  it("parses p4 client -o output including AltRoots and View", () => {
    const spec = parseClientForm(`Client:\talpha
Owner:\talvaro
Host:\tlinux-dev
Root:\t/home/alvaro/alpha
AltRoots:
	/mnt/alpha
View:
	//depot/alpha/... //alpha/alpha/...
	-//depot/alpha/tmp/... //alpha/alpha/tmp/...
`);
    assert.ok(spec);
    assert.equal(spec.client, "alpha");
    assert.equal(spec.root, "/home/alvaro/alpha");
    assert.deepEqual(spec.altRoots, ["/mnt/alpha"]);
    assert.deepEqual(spec.view, [
      "//depot/alpha/... //alpha/alpha/...",
      "-//depot/alpha/tmp/... //alpha/alpha/tmp/...",
    ]);
  });
});
