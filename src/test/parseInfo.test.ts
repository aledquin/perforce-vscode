import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseInfoZtag } from "../p4/parseInfo";

describe("parseInfoZtag", () => {
  it("reads user, host, client, and server fields from p4 -ztag info", () => {
    const info = parseInfoZtag(`... userName alvaro
... clientName alpha
... clientHost linux-dev
... clientRoot /home/alvaro/alpha
... serverAddress ssl:1666
`);
    assert.deepEqual(info, {
      userName: "alvaro",
      clientName: "alpha",
      clientHost: "linux-dev",
      clientRoot: "/home/alvaro/alpha",
      serverAddress: "ssl:1666",
    });
  });
});
