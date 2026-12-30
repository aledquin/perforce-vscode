import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assignProviders } from "../discovery/assignProviders";
import type { P4Result, P4Runner } from "../p4/p4Cli";
import { loadClientWorkspace } from "../services/workspaceService";
import type { ProviderAssignment } from "../discovery/assignProviders";
import {
  ProviderRegistry,
  labelForGroup,
  type ResourceGroupHandle,
  type ScmApi,
  type SourceControlHandle,
} from "../scm/providerRegistry";

class FakeSourceControl implements SourceControlHandle {
  groups: ResourceGroupHandle[] = [];
  disposed = false;
  inputVisible = true;
  inputPlaceholder = "";
  inputValue = "";
  changelistId = "";
  clientName = "";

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

  createSourceControl(id: string, label: string, rootUriPath: string): SourceControlHandle {
    const provider = new FakeSourceControl(id, label, rootUriPath);
    this.created.push(provider);
    return provider;
  }
}

describe("changelist description bars and headers", () => {
  it("puts the changelist number and description on one line and leaves the count to the end of that line", () => {
    assert.equal(labelForGroup({ id: "default", description: "Default", files: [{ path: "/a", action: "edit" }] }), "Default");
    assert.equal(
      labelForGroup({
        id: "1842",
        description: "Fix login\nMore detail",
        files: [
          { path: "/a", action: "edit" },
          { path: "/b", action: "add" },
        ],
      }),
      "1842  Fix login",
    );
    assert.equal(
      labelForGroup({ id: "1842-shelved", description: "Shelved", files: [{ path: "/a", action: "shelved" }] }),
      "1842  Shelved",
    );
    assert.equal(
      labelForGroup({ id: "untracked", description: "Untracked", files: [{ path: "/n", action: "untracked" }] }),
      "Untracked",
    );
  });

  it("gives every changelist except Untracked its own description bar", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    registry.sync(assignProviders(["/work"], [{ name: "workshop", roots: ["/work"] }]));
    registry.applyChangelists("workshop", [
      {
        id: "default",
        description: "Default",
        files: [{ path: "/work/app.ts", action: "edit" }],
      },
      {
        id: "1842",
        description: "Fix login",
        files: [{ path: "/work/auth.ts", action: "edit" }],
      },
      {
        id: "1842-shelved",
        description: "Shelved",
        files: [{ path: "/work/auth.ts", action: "shelved" }],
      },
      {
        id: "untracked",
        description: "Untracked",
        files: [{ path: "/work/notes.txt", action: "untracked" }],
      },
    ]);

    const defaults = registry.providerForChangelist("workshop", "default");
    const numbered = registry.providerForChangelist("workshop", "1842");
    const untracked = registry.providerForChangelist("workshop", "untracked");

    assert.ok(defaults);
    assert.ok(numbered);
    assert.ok(untracked);
    assert.equal(defaults.inputVisible, true);
    assert.equal(numbered.inputVisible, true);
    assert.equal(untracked.inputVisible, false);
    assert.equal(numbered.inputValue, "Fix login");
    assert.equal(defaults.groups[0]?.label, "Default");
    assert.equal(numbered.groups[0]?.label, "1842  Fix login");
    assert.equal(untracked.groups[0]?.label, "Untracked");
    assert.equal(
      numbered.groups.some((group) => group.id === "1842-shelved" && group.label === "1842  Shelved"),
      true,
    );
    assert.equal(
      scm.created.some((provider) => provider.changelistId === "1842-shelved"),
      false,
    );
  });

  it("keeps a typed description when refresh repeats the same changelist", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    registry.sync(assignProviders(["/work"], [{ name: "workshop", roots: ["/work"] }]));
    const snapshot = [
      {
        id: "1842",
        description: "Fix login",
        files: [{ path: "/work/auth.ts", action: "edit" }],
      },
    ];
    registry.applyChangelists("workshop", snapshot);
    const numbered = registry.providerForChangelist("workshop", "1842");
    assert.ok(numbered);
    numbered.inputValue = "Fix login and sessions";

    registry.applyChangelists("workshop", snapshot);

    assert.equal(registry.providerForChangelist("workshop", "1842"), numbered);
    assert.equal(numbered.inputValue, "Fix login and sessions");
  });

  it("keeps the full changelist description in the bar", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    registry.sync(assignProviders(["/work"], [{ name: "workshop", roots: ["/work"] }]));
    registry.applyChangelists("workshop", [
      {
        id: "1842",
        description: "Fix login\nMore detail",
        files: [{ path: "/work/auth.ts", action: "edit" }],
      },
    ]);

    assert.equal(registry.providerForChangelist("workshop", "1842")?.inputValue, "Fix login\nMore detail");
    assert.equal(registry.providerForChangelist("workshop", "1842")?.groups[0]?.label, "1842  Fix login");
  });

  it("keeps Untracked after a changelist that appears on a later refresh", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    registry.sync(assignProviders(["/work"], [{ name: "workshop", roots: ["/work"] }]));
    registry.applyChangelists("workshop", [
      { id: "default", description: "Default", files: [] },
      { id: "1842", description: "Fix login", files: [] },
      { id: "untracked", description: "Untracked", files: [{ path: "/work/notes.txt", action: "untracked" }] },
    ]);
    registry.applyChangelists("workshop", [
      { id: "default", description: "Default", files: [] },
      { id: "1842", description: "Fix login", files: [] },
      { id: "1901", description: "Add cache", files: [] },
      { id: "untracked", description: "Untracked", files: [{ path: "/work/notes.txt", action: "untracked" }] },
    ]);

    assert.deepEqual(
      registry.providersForClient("workshop").map((provider) => provider.changelistId),
      ["default", "1842", "1901", "untracked"],
    );
  });

  it("fills a shelf-only changelist bar with the changelist description", () => {
    const scm = new FakeScm();
    const registry = new ProviderRegistry(scm);
    registry.sync(assignProviders(["/work"], [{ name: "workshop", roots: ["/work"] }]));
    registry.applyChangelists("workshop", [
      { id: "default", description: "Default", files: [] },
      {
        id: "1842-shelved",
        description: "Fix login\nMore detail",
        files: [{ path: "/work/auth.ts", action: "shelved" }],
      },
    ]);

    assert.equal(
      registry.providerForChangelist("workshop", "1842")?.inputValue,
      "Fix login\nMore detail",
    );
  });

  it("asks Perforce for the full pending changelist description", async () => {
    const assignment: ProviderAssignment = {
      clientName: "workshop",
      mappedPaths: ["/work"],
      rootUriPath: "/work",
    };
    const commands: string[] = [];
    const p4: P4Runner = {
      async run(args: string[]): Promise<P4Result> {
        commands.push(args.join(" "));
        return { code: 0, stdout: "", stderr: "" };
      },
    };

    await loadClientWorkspace(p4, assignment, ["/work"]);

    assert.equal(commands.includes("-ztag changes -s pending -l -c workshop"), true);
  });
});
