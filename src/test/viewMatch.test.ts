import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assignProviders, providerClaimsPath } from "../discovery/assignProviders";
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

  it("stops claiming a subdirectory excluded under a broader include", () => {
    const result = assignProviders(
      ["/work/alpha"],
      [
        {
          name: "alpha",
          roots: ["/work/alpha"],
          view: [
            "//depot/... //alpha/...",
            "-//depot/docs/... //alpha/docs/...",
          ],
        },
      ],
    );
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.assignments.length, 1);
    const assignment = result.assignments[0];
    assert.equal(providerClaimsPath(assignment, "/work/alpha/src/app.ts"), true);
    assert.equal(providerClaimsPath(assignment, "/work/alpha/docs/readme.md"), false);
    assert.equal(providerClaimsPath(assignment, "/work/alpha/docs"), false);
  });

  it("treats a leading overlay marker as an include", () => {
    const result = assignProviders(
      ["/work/alpha"],
      [
        {
          name: "alpha",
          roots: ["/work/alpha"],
          view: ["+//depot/src/... //alpha/src/..."],
        },
      ],
    );
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.deepEqual(result.assignments[0].mappedPaths, ["/work/alpha/src"]);
  });

  it("does not treat a subdirectory exclude as overlap with a client that maps only that folder", () => {
    const result = assignProviders(
      ["/work"],
      [
        {
          name: "alpha",
          roots: ["/work/alpha"],
          view: [
            "//depot/alpha/... //alpha/...",
            "-//depot/alpha/docs/... //alpha/docs/...",
          ],
        },
        {
          name: "docs",
          roots: ["/work/alpha/docs"],
          view: ["//depot/docs/... //docs/..."],
        },
      ],
    );
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.assignments.length, 2);
    const alpha = result.assignments.find((item) => item.clientName === "alpha");
    const docs = result.assignments.find((item) => item.clientName === "docs");
    assert.ok(alpha);
    assert.ok(docs);
    assert.equal(providerClaimsPath(alpha, "/work/alpha/src/app.ts"), true);
    assert.equal(providerClaimsPath(alpha, "/work/alpha/docs/readme.md"), false);
    assert.equal(providerClaimsPath(docs, "/work/alpha/docs/readme.md"), true);
  });
});
