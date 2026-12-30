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

  constructor(
    readonly id: string,
    public label: string,
    readonly rootUriPath: string,
  ) {}

  createResourceGroup(id: string, label: string): ResourceGroupHandle {
    const group: ResourceGroupHandle = {
      id,
      label,
      resourceStates: [],
      dispose: () => {
        const index = this.groups.indexOf(group);
        if (index >= 0) {
          this.groups.splice(index, 1);
        }
      },
    };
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

describe("changelist headers in one Source Control provider", () => {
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

  it("keeps every changelist as a group in the client's single Source Control provider", () => {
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

    const provider = registry.providerForClient("workshop");
    assert.ok(provider);
    assert.equal(scm.created.length, 1);
    assert.equal(provider.id, "perforce");
    assert.equal(provider.label, "Perforce: workshop");
    assert.deepEqual(
      provider.groups.map((group) => group.id),
      ["default", "1842", "1842-shelved", "untracked"],
    );
    assert.equal(provider.groups[0]?.label, "Default");
    assert.equal(provider.groups[1]?.label, "1842  Fix login");
    assert.equal(provider.groups[2]?.label, "1842  Shelved");
    assert.equal(provider.groups[3]?.label, "Untracked");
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

    assert.equal(scm.created.filter((provider) => !provider.disposed).length, 1);
    assert.deepEqual(
      registry.providerForClient("workshop")?.groups.map((group) => group.id),
      ["default", "1842", "1901", "untracked"],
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
