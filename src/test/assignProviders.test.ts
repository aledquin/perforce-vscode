import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assignProviders,
  providerClaimsPath,
  type ClientMapping,
  type ProviderAssignment,
} from "../discovery/assignProviders";

function assignmentFor(
  assignments: ProviderAssignment[],
  clientName: string,
): ProviderAssignment {
  const found = assignments.find((item) => item.clientName === clientName);
  assert.ok(found, `expected a provider assignment for client ${clientName}`);
  return found;
}

describe("provider assignment", () => {
  it("creates one provider for a single Explorer folder mapped to one client", () => {
    const clients: ClientMapping[] = [
      { name: "ws-main", roots: ["/work/main"] },
    ];

    const result = assignProviders(["/work/main"], clients);

    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.assignments.length, 1);
    const assignment = assignmentFor(result.assignments, "ws-main");
    assert.deepEqual(assignment.mappedPaths, ["/work/main"]);
    assert.equal(assignment.rootUriPath, "/work/main");
    assert.equal(providerClaimsPath(assignment, "/work/main/src/app.ts"), true);
    assert.equal(providerClaimsPath(assignment, "/work/other/readme.md"), false);
  });

  it("uses one provider when two Explorer folders map to the same client", () => {
    const clients: ClientMapping[] = [
      { name: "ws-main", roots: ["/depot/client"] },
    ];

    const result = assignProviders(
      ["/depot/client/app", "/depot/client/lib"],
      clients,
    );

    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.assignments.length, 1);
    const assignment = assignmentFor(result.assignments, "ws-main");
    assert.deepEqual(assignment.mappedPaths.slice().sort(), [
      "/depot/client/app",
      "/depot/client/lib",
    ]);
    assert.equal(providerClaimsPath(assignment, "/depot/client/app/a.ts"), true);
    assert.equal(providerClaimsPath(assignment, "/depot/client/lib/b.ts"), true);
    assert.equal(providerClaimsPath(assignment, "/depot/client/other/c.ts"), false);
  });

  it("does not claim Explorer files that sit outside every client mapping", () => {
    const clients: ClientMapping[] = [
      { name: "ws-main", roots: ["/work/main"] },
    ];

    const result = assignProviders(["/work"], clients);

    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.assignments.length, 1);
    const assignment = assignmentFor(result.assignments, "ws-main");
    assert.deepEqual(assignment.mappedPaths, ["/work/main"]);
    assert.equal(providerClaimsPath(assignment, "/work/main/file.ts"), true);
    assert.equal(providerClaimsPath(assignment, "/work/notes/todo.txt"), false);
  });
});

describe("sibling folders under one Explorer root", () => {
  it("creates a separate provider for each sibling folder mapped to a different client", () => {
    const clients: ClientMapping[] = [
      { name: "client-alpha", roots: ["/workspace/alpha"] },
      { name: "client-beta", roots: ["/workspace/beta"] },
    ];

    const result = assignProviders(["/workspace"], clients);

    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.assignments.length, 2);

    const alpha = assignmentFor(result.assignments, "client-alpha");
    const beta = assignmentFor(result.assignments, "client-beta");

    assert.deepEqual(alpha.mappedPaths, ["/workspace/alpha"]);
    assert.deepEqual(beta.mappedPaths, ["/workspace/beta"]);
    assert.equal(alpha.rootUriPath, "/workspace/alpha");
    assert.equal(beta.rootUriPath, "/workspace/beta");

    assert.equal(providerClaimsPath(alpha, "/workspace/alpha/src/a.ts"), true);
    assert.equal(providerClaimsPath(alpha, "/workspace/beta/src/b.ts"), false);
    assert.equal(providerClaimsPath(beta, "/workspace/beta/src/b.ts"), true);
    assert.equal(providerClaimsPath(beta, "/workspace/alpha/src/a.ts"), false);
    assert.equal(providerClaimsPath(alpha, "/workspace/shared/readme.md"), false);
    assert.equal(providerClaimsPath(beta, "/workspace/shared/readme.md"), false);
  });

  it("keeps each sibling provider scoped when the Explorer opens the sibling folders directly", () => {
    const clients: ClientMapping[] = [
      { name: "client-alpha", roots: ["/workspace/alpha"] },
      { name: "client-beta", roots: ["/workspace/beta"] },
    ];

    const result = assignProviders(
      ["/workspace/alpha", "/workspace/beta"],
      clients,
    );

    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.assignments.length, 2);
    assert.equal(
      assignmentFor(result.assignments, "client-alpha").rootUriPath,
      "/workspace/alpha",
    );
    assert.equal(
      assignmentFor(result.assignments, "client-beta").rootUriPath,
      "/workspace/beta",
    );
  });
});

describe("unsupported overlapping mappings", () => {
  it("refuses two clients whose roots are the same path", () => {
    const clients: ClientMapping[] = [
      { name: "client-one", roots: ["/work/shared"] },
      { name: "client-two", roots: ["/work/shared"] },
    ];

    const result = assignProviders(["/work/shared"], clients);

    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.reason, "overlap");
    assert.equal(result.path, "/work/shared");
    assert.deepEqual(result.clients.slice().sort(), ["client-one", "client-two"]);
  });

  it("refuses nested client roots that overlap on the same path", () => {
    const clients: ClientMapping[] = [
      { name: "client-outer", roots: ["/work"] },
      { name: "client-inner", roots: ["/work/nested"] },
    ];

    const result = assignProviders(["/work"], clients);

    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.reason, "overlap");
    assert.equal(result.path, "/work/nested");
    assert.deepEqual(result.clients.slice().sort(), [
      "client-inner",
      "client-outer",
    ]);
  });

  it("refuses overlap through an AltRoot on the same Explorer path", () => {
    const clients: ClientMapping[] = [
      { name: "client-one", roots: ["/mnt/one", "/work/shared"] },
      { name: "client-two", roots: ["/work/shared"] },
    ];

    const result = assignProviders(["/work/shared"], clients);

    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.reason, "overlap");
    assert.equal(result.path, "/work/shared");
    assert.deepEqual(result.clients.slice().sort(), ["client-one", "client-two"]);
  });
});
