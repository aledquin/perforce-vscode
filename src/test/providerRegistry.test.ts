import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assignProviders } from "../discovery/assignProviders";
import {
  ProviderRegistry,
  type ResourceGroupHandle,
  type ScmApi,
  type SourceControlHandle,
} from "../scm/providerRegistry";

class FakeSourceControl implements SourceControlHandle {
  groups: ResourceGroupHandle[] = [];
  disposed = false;
  changelistId = "";
  clientName = "";
  inputVisible = true;
  inputPlaceholder = "";
  inputValue = "";

  constructor(
    readonly id: string,
    public label: string,
    readonly rootUriPath: string,
  ) {}

  createResourceGroup(id: string, label: string): ResourceGroupHandle {
    const group: ResourceGroupHandle = { id, label, resourceStates: [] };
    this.groups.push(group);
    return group;
  }

  dispose(): void {
    this.disposed = true;
  }
}

class FakeScm implements ScmApi {
  created: FakeSourceControl[] = [];

  createSourceControl(
    id: string,
    label: string,
    rootUriPath: string,
  ): SourceControlHandle {
    const provider = new FakeSourceControl(id, label, rootUriPath);
    this.created.push(provider);
    return provider;
  }
}

describe("SCM provider registry", () => {
  it("creates one Source Control provider per assigned client", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    const assignment = assignProviders(
      ["/workspace"],
      [
        { name: "client-alpha", roots: ["/workspace/alpha"] },
        { name: "client-beta", roots: ["/workspace/beta"] },
      ],
    );

    const status = registry.sync(assignment);

    assert.equal(status.kind, "ready");
    assert.equal(scm.created.length, 2);
    assert.deepEqual(
      scm.created.map((provider) => provider.rootUriPath).sort(),
      ["/workspace/alpha", "/workspace/beta"],
    );
    assert.ok(scm.created.every((provider) => provider.id === "perforce"));
    assert.ok(
      scm.created.some((provider) => provider.label.includes("client-alpha")),
    );
    assert.ok(
      scm.created.some((provider) => provider.label.includes("client-beta")),
    );
  });

  it("keeps each provider's changelists and files separate", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    registry.sync(
      assignProviders(
        ["/workspace"],
        [
          { name: "client-alpha", roots: ["/workspace/alpha"] },
          { name: "client-beta", roots: ["/workspace/beta"] },
        ],
      ),
    );

    registry.applyChangelists("client-alpha", [
      {
        id: "default",
        description: "Default",
        files: [{ path: "/workspace/alpha/a.ts", action: "edit" }],
      },
      {
        id: "1842",
        description: "Fix login",
        files: [{ path: "/workspace/alpha/auth.ts", action: "edit" }],
      },
    ]);
    registry.applyChangelists("client-beta", [
      {
        id: "default",
        description: "Default",
        files: [{ path: "/workspace/beta/b.ts", action: "add" }],
      },
    ]);

    const alpha = registry.providersForClient("client-alpha");
    const beta = registry.providersForClient("client-beta");
    assert.equal(alpha.length > 0, true);
    assert.equal(beta.length > 0, true);

    const alphaFiles = alpha.flatMap((provider) =>
      provider.groups.flatMap((group) => group.resourceStates.map((state) => state.path)),
    );
    const betaFiles = beta.flatMap((provider) =>
      provider.groups.flatMap((group) => group.resourceStates.map((state) => state.path)),
    );

    assert.deepEqual(alphaFiles.sort(), [
      "/workspace/alpha/a.ts",
      "/workspace/alpha/auth.ts",
    ]);
    assert.deepEqual(betaFiles, ["/workspace/beta/b.ts"]);
    assert.equal(
      alpha.some((provider) => provider.groups.some((group) => group.id === "1842")),
      true,
    );
    assert.equal(
      beta.some((provider) => provider.groups.some((group) => group.id === "1842")),
      false,
    );
  });

  it("reuses the same Source Control provider on a later refresh", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    const assignment = assignProviders(
      ["/workspace"],
      [{ name: "client-alpha", roots: ["/workspace/alpha"] }],
    );

    registry.sync(assignment);
    const first = registry.providerForClient("client-alpha");
    registry.sync(assignment);
    const second = registry.providerForClient("client-alpha");

    assert.equal(scm.created.length, 1);
    assert.equal(first, second);
    assert.equal((first as FakeSourceControl).disposed, false);
  });

  it("updates changelist groups in place so refresh does not recreate them", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    registry.sync(
      assignProviders(["/workspace"], [{ name: "client-alpha", roots: ["/workspace/alpha"] }]),
    );
    registry.applyChangelists("client-alpha", [
      {
        id: "default",
        description: "Default",
        files: [{ path: "/workspace/alpha/a.ts", action: "edit" }],
      },
    ]);
    const firstGroup = registry.providerForClient("client-alpha")?.groups[0];

    registry.applyChangelists("client-alpha", [
      {
        id: "default",
        description: "Default",
        files: [{ path: "/workspace/alpha/b.ts", action: "edit" }],
      },
    ]);
    const secondGroup = registry.providerForClient("client-alpha")?.groups[0];

    assert.equal(firstGroup, secondGroup);
    assert.deepEqual(secondGroup?.resourceStates, [
      { path: "/workspace/alpha/b.ts", action: "edit" },
    ]);
  });

  it("creates no providers when client mappings overlap", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    const assignment = assignProviders(
      ["/work/shared"],
      [
        { name: "client-one", roots: ["/work/shared"] },
        { name: "client-two", roots: ["/work/shared"] },
      ],
    );

    const status = registry.sync(assignment);

    assert.equal(status.kind, "overlap");
    if (status.kind !== "overlap") {
      return;
    }
    assert.equal(status.path, "/work/shared");
    assert.equal(scm.created.length, 0);
    assert.equal(registry.providerForClient("client-one"), undefined);
    assert.equal(registry.providerForClient("client-two"), undefined);
  });
});
