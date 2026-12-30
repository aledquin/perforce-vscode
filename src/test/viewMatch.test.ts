import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assignProviders } from "../discovery/assignProviders";
import { parseZtagClients } from "../p4/parseClients";

describe("client view matching", () => {
  it("parses View lines from tagged client specs", () => {
    const clients = parseZtagClients(
      [
        "... client alpha",
        "... Root /work/alpha",
        "... Host ",
        "... View0 //depot/src/... //alpha/src/...",
        "",
      ].join("\n"),
    );
    assert.deepEqual(clients[0].view, ["//depot/src/... //alpha/src/..."]);
  });

  it("does not claim an Explorer folder excluded by the client view", () => {
    const result = assignProviders(
      ["/work/alpha/docs"],
      [
        {
          name: "alpha",
          roots: ["/work/alpha"],
          view: ["//depot/src/... //alpha/src/..."],
        },
      ],
    );
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.assignments.length, 0);
  });

  it("claims only the view-mapped subdirectory of a client root", () => {
    const result = assignProviders(
      ["/work/alpha"],
      [
        {
          name: "alpha",
          roots: ["/work/alpha"],
          view: ["//depot/src/... //alpha/src/..."],
        },
      ],
    );
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.deepEqual(result.assignments[0].mappedPaths, ["/work/alpha/src"]);
  });
});
