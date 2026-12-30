import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatP4CommandLog, redactSecrets } from "../p4/redactSecrets";

describe("redactSecrets", () => {
  it("omits ticket values and passwords from command logs", () => {
    const logged = formatP4CommandLog("login", ["-a"], {
      stdin: "super-secret-password",
      env: { P4PASSWD: "ticket-value-ABCDEF", P4PORT: "ssl:1666" },
    });
    assert.match(logged, /p4 login/);
    assert.doesNotMatch(logged, /super-secret-password/);
    assert.doesNotMatch(logged, /ticket-value-ABCDEF/);
    assert.doesNotMatch(logged, /P4PASSWD/);
  });

  it("redacts password flags and ticket-like tokens in error text", () => {
    const redacted = redactSecrets("p4 -P hunter2 login failed for ticket 1234567890ABCDEF1234567890ABCDEF");
    assert.doesNotMatch(redacted, /hunter2/);
    assert.doesNotMatch(redacted, /1234567890ABCDEF1234567890ABCDEF/);
  });
});
