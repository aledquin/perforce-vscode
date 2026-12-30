import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientChoiceForAdd } from "../clientMap/chooseClient";
import {
  replaceViewInFormSpec,
  viewLinesFromFormSpec,
} from "../clientMap/clientSpec";
import { resolveDepotPath } from "../clientMap/depotPath";
import { saveClientView } from "../clientMap/saveClientView";
import { clientMapChildren, clientMapRoots } from "../clientMap/treeModel";
import {
  addDirectoryMapping,
  addFileMapping,
  directoryIncludeLine,
  fileIncludeLine,
  removeMapping,
} from "../clientMap/viewEdits";
import { parseViewLines } from "../clientMap/viewLines";
import { assignProviders, type ClientMapping } from "../discovery/assignProviders";
import {
  clientMappingFromTaggedSpec,
  discoverClients,
} from "../discovery/discoverClients";
import { isWriteCommand } from "../p4/writeQueue";
import type { P4Result, P4Runner } from "../p4/p4Cli";

const alpha: ClientMapping = {
  name: "alpha",
  roots: ["/work/alpha"],
  view: [
    "//depot/app/... //alpha/app/...",
    "-//depot/app/docs/... //alpha/app/docs/...",
    "+//depot/app/docs/keep/... //alpha/app/docs/keep/...",
  ],
};

class RecordingP4 implements P4Runner {
  calls: { args: string[]; stdin?: string }[] = [];
  constructor(private readonly handler: (args: string[], stdin?: string) => P4Result) {}
  async run(args: string[], options?: { stdin?: string }): Promise<P4Result> {
    this.calls.push({ args, stdin: options?.stdin });
    return this.handler(args, options?.stdin);
  }
}

const formSpec = [
  "Client:\talpha",
  "",
  "Owner:\talice",
  "",
  "Root:\t/work/alpha",
  "",
  "View:",
  "\t//depot/app/... //alpha/app/...",
  "",
].join("\n");

describe("client map view parse and tree", () => {
  it("parses include, exclude, and overlay lines in spec order", () => {
    const lines = parseViewLines(alpha);
    assert.deepEqual(
      lines.map((line) => line.kind),
      ["include", "exclude", "overlay"],
    );
    assert.equal(lines[0]?.localPath, "/work/alpha/app");
    assert.equal(lines[1]?.localPath, "/work/alpha/app/docs");
    assert.equal(lines[2]?.localPath, "/work/alpha/app/docs/keep");
  });

  it("keeps quoted paths visible and marks them unresolved for editing", () => {
    const lines = parseViewLines({
      name: "alpha",
      roots: ["/work/alpha"],
      view: ['"//depot/my files/..." "//alpha/my files/..."'],
    });
    assert.equal(lines[0]?.quoted, true);
    assert.equal(lines[0]?.editable, false);
    assert.equal(lines[0]?.unresolved, true);
  });

  it("builds one tree root per active client and keeps spec order under it", () => {
    const assignment = assignProviders(["/work/alpha"], [alpha]);
    assert.equal(assignment.ok, true);
    if (!assignment.ok) {
      return;
    }
    const roots = clientMapRoots([alpha], assignment.assignments);
    assert.deepEqual(
      roots.map((node) => node.clientName),
      ["alpha"],
    );
    assert.deepEqual(
      clientMapChildren(alpha).map((node) => node.line.kind),
      ["include", "exclude", "overlay"],
    );
  });
});

describe("client map discovery and fallback", () => {
  it("copies View lines from p4 client -o during discovery", async () => {
    const p4 = new RecordingP4((args) => {
      const key = args.join(" ");
      if (key === "-ztag clients") {
        return {
          code: 0,
          stderr: "",
          stdout: ["... client alpha", "... Host testhost", "... Root /work/alpha", ""].join("\n"),
        };
      }
      if (key === "-ztag client -o alpha") {
        return {
          code: 0,
          stderr: "",
          stdout: [
            "... Client alpha",
            "... Host testhost",
            "... Root /work/alpha",
            "... View0 //depot/app/... //alpha/app/...",
            "",
          ].join("\n"),
        };
      }
      throw new Error(`unexpected p4 ${key}`);
    });
    const result = await discoverClients(p4, "testhost", "");
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.deepEqual(result.clients[0]?.view, ["//depot/app/... //alpha/app/..."]);
  });

  it("keeps View and AltRoots on the fallback client mapping", () => {
    const mapping = clientMappingFromTaggedSpec(
      "alpha",
      [
        "... Client alpha",
        "... Root /work/alpha",
        "... Host testhost",
        "... AltRoots /mnt/alpha",
        "... View0 //depot/app/... //alpha/app/...",
        "",
      ].join("\n"),
      "/tmp",
    );
    assert.deepEqual(mapping.roots, ["/work/alpha", "/mnt/alpha"]);
    assert.deepEqual(mapping.view, ["//depot/app/... //alpha/app/..."]);
    assert.equal(mapping.host, "testhost");
  });
});

describe("client map add and remove", () => {
  it("builds a directory include with /...", () => {
    assert.equal(
      directoryIncludeLine("//depot/app/lib", "alpha", "app/lib"),
      "//depot/app/lib/... //alpha/app/lib/...",
    );
    const added = addDirectoryMapping(
      { name: "alpha", roots: ["/work/alpha"], view: ["//depot/app/... //alpha/app/..."] },
      "/work/alpha/lib",
      "//depot/lib",
    );
    assert.equal(added.ok, true);
    if (!added.ok) {
      return;
    }
    assert.equal(added.view.at(-1), "//depot/lib/... //alpha/lib/...");
  });

  it("builds a file include without /...", () => {
    assert.equal(
      fileIncludeLine("//depot/app/readme.md", "alpha", "app/readme.md"),
      "//depot/app/readme.md //alpha/app/readme.md",
    );
    const added = addFileMapping(
      { name: "alpha", roots: ["/work/alpha"], view: ["//depot/other/... //alpha/other/..."] },
      "/work/alpha/readme.md",
      "//depot/readme.md",
    );
    assert.equal(added.ok, true);
    if (!added.ok) {
      return;
    }
    assert.equal(added.view.at(-1), "//depot/readme.md //alpha/readme.md");
  });

  it("deletes an exact include line", () => {
    const removed = removeMapping(
      {
        name: "alpha",
        roots: ["/work/alpha"],
        view: ["//depot/app/... //alpha/app/...", "//depot/lib/... //alpha/lib/..."],
      },
      "/work/alpha/lib",
    );
    assert.equal(removed.ok, true);
    if (!removed.ok) {
      return;
    }
    assert.deepEqual(removed.view, ["//depot/app/... //alpha/app/..."]);
  });

  it("appends an exclude when removing a child of a broader include", () => {
    const removed = removeMapping(
      { name: "alpha", roots: ["/work/alpha"], view: ["//depot/app/... //alpha/app/..."] },
      "/work/alpha/app/docs",
    );
    assert.equal(removed.ok, true);
    if (!removed.ok) {
      return;
    }
    assert.equal(removed.view.at(-1), "-//depot/app/docs/... //alpha/app/docs/...");
  });

  it("deletes an exclude line to restore the broader include", () => {
    const removed = removeMapping(alpha, "/work/alpha/app/docs");
    assert.equal(removed.ok, true);
    if (!removed.ok) {
      return;
    }
    assert.equal(
      removed.view.includes("-//depot/app/docs/... //alpha/app/docs/..."),
      false,
    );
  });

  it("refuses to delete the last remaining include", () => {
    const removed = removeMapping(
      { name: "alpha", roots: ["/work/alpha"], view: ["//depot/app/... //alpha/app/..."] },
      "/work/alpha/app",
    );
    assert.equal(removed.ok, false);
  });

  it("refuses to edit a quoted path", () => {
    const removed = removeMapping(
      {
        name: "alpha",
        roots: ["/work/alpha"],
        view: ['"//depot/my files/..." "//alpha/my files/..."'],
      },
      "/work/alpha/my files",
      { rawLine: '"//depot/my files/..." "//alpha/my files/..."' },
    );
    assert.equal(removed.ok, false);
  });

  it("uses the claiming client for Add and asks when the path is unclaimed", () => {
    const assignment = assignProviders(
      ["/work/alpha", "/work/beta"],
      [
        { name: "alpha", roots: ["/work/alpha"] },
        { name: "beta", roots: ["/work/beta"] },
      ],
    );
    assert.equal(assignment.ok, true);
    if (!assignment.ok) {
      return;
    }
    assert.deepEqual(clientChoiceForAdd(assignment.assignments, "/work/alpha/src"), {
      kind: "one",
      clientName: "alpha",
    });
    assert.deepEqual(clientChoiceForAdd(assignment.assignments, "/work/other"), {
      kind: "ask",
      clientNames: ["alpha", "beta"],
    });
  });

  it("derives a depot path from the parent View line when p4 where fails", async () => {
    const p4 = new RecordingP4(() => ({ code: 1, stdout: "", stderr: "no mapping" }));
    const resolved = await resolveDepotPath(
      p4,
      { name: "alpha", roots: ["/work/alpha"], view: ["//depot/app/... //alpha/app/..."] },
      "/work/alpha/app/lib",
      true,
    );
    assert.deepEqual(resolved, {
      ok: true,
      depotPath: "//depot/app/lib/...",
      source: "parent",
    });
  });
});

describe("client map save", () => {
  it("rewrites only the View section of a client form spec", () => {
    const next = replaceViewInFormSpec(formSpec, [
      "//depot/app/... //alpha/app/...",
      "//depot/lib/... //alpha/lib/...",
    ]);
    assert.match(next, /Owner:\talice/);
    assert.match(next, /Root:\t\/work\/alpha/);
    assert.deepEqual(viewLinesFromFormSpec(next), [
      "//depot/app/... //alpha/app/...",
      "//depot/lib/... //alpha/lib/...",
    ]);
  });

  it("queues client -i as a write and leaves client -o as a read", () => {
    assert.equal(isWriteCommand(["client", "-i"]), true);
    assert.equal(isWriteCommand(["client", "-o", "alpha"]), false);
    assert.equal(isWriteCommand(["-ztag", "client", "-o", "alpha"]), false);
  });

  it("sends the edited spec on client -i stdin", async () => {
    const p4 = new RecordingP4((args) => {
      if (args[0] === "client" && args[1] === "-o") {
        return { code: 0, stdout: formSpec, stderr: "" };
      }
      if (args[0] === "client" && args[1] === "-i") {
        return { code: 0, stdout: "Client alpha saved.", stderr: "" };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    const result = await saveClientView({
      p4,
      clientName: "alpha",
      nextView: ["//depot/app/... //alpha/app/...", "//depot/lib/... //alpha/lib/..."],
      explorerFolders: ["/work/alpha"],
      clients: [{ name: "alpha", roots: ["/work/alpha"], view: ["//depot/app/... //alpha/app/..."] }],
    });
    assert.equal(result.ok, true);
    const write = p4.calls.find((call) => call.args[0] === "client" && call.args[1] === "-i");
    assert.ok(write?.stdin?.includes("//depot/lib/... //alpha/lib/..."));
    assert.ok(write?.stdin?.includes("Owner:\talice"));
  });

  it("refuses a proposed View that would overlap another client", async () => {
    const p4 = new RecordingP4((args) => {
      if (args[0] === "client" && args[1] === "-o") {
        return { code: 0, stdout: formSpec, stderr: "" };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    const result = await saveClientView({
      p4,
      clientName: "alpha",
      nextView: ["//depot/... //alpha/..."],
      explorerFolders: ["/work"],
      clients: [
        { name: "alpha", roots: ["/work/alpha"], view: ["//depot/app/... //alpha/app/..."] },
        { name: "beta", roots: ["/work/alpha/app"], view: ["//depot/app/... //beta/..."] },
      ],
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.refresh, false);
    assert.match(result.reason, /Overlapping/);
    assert.equal(
      p4.calls.some((call) => call.args[1] === "-i"),
      false,
    );
  });

  it("does not refresh providers when client -i fails", async () => {
    const p4 = new RecordingP4((args) => {
      if (args[0] === "client" && args[1] === "-o") {
        return { code: 0, stdout: formSpec, stderr: "" };
      }
      if (args[0] === "client" && args[1] === "-i") {
        return { code: 1, stdout: "", stderr: "Error in client specification." };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    const result = await saveClientView({
      p4,
      clientName: "alpha",
      nextView: ["//depot/app/... //alpha/app/...", "//depot/lib/... //alpha/lib/..."],
      explorerFolders: ["/work/alpha"],
      clients: [{ name: "alpha", roots: ["/work/alpha"], view: ["//depot/app/... //alpha/app/..."] }],
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.refresh, false);
    assert.match(result.reason, /Error in client specification/);
  });
});
