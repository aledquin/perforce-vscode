import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addDepotPathToMap,
  loadFileHistory,
  removeDepotPathFromMap,
  syncDepotNode,
} from "../depotBrowser/depotActions";
import { loadDepotChildren, loadDepotRoots, P4_CLI_MISSING_MESSAGE } from "../depotBrowser/loadDepot";
import { parseDepotNames, parseDirPaths, parseFilelog } from "../depotBrowser/parseDepot";
import { describeDepotNode, type DepotNode } from "../depotBrowser/treeModel";
import type { P4Result, P4Runner } from "../p4/p4Cli";

class RecordingP4 implements P4Runner {
  calls: { args: string[]; stdin?: string }[] = [];
  constructor(private readonly handler: (args: string[], stdin?: string) => P4Result | Promise<P4Result>) {}
  async run(args: string[], options?: { stdin?: string; client?: string }): Promise<P4Result> {
    this.calls.push({ args, stdin: options?.stdin });
    return this.handler(args, options?.stdin);
  }
}

function callArgs(p4: RecordingP4): string[][] {
  return p4.calls.map((call) => call.args);
}

function hasVerb(p4: RecordingP4, verb: string): boolean {
  return p4.calls.some((call) => call.args.includes(verb));
}

function depotNode(kind: DepotNode["kind"], depotPath: string): DepotNode {
  const label = depotPath.replace(/^\/\//, "").split("/").at(-1) ?? depotPath;
  if (kind === "file") {
    return {
      kind,
      depotPath,
      label,
      collapsible: "none",
      contextValue: "perforce.depotBrowser.file",
    };
  }
  return {
    kind,
    depotPath,
    label,
    collapsible: "collapsed",
    contextValue: kind === "depot" ? "perforce.depotBrowser.depot" : "perforce.depotBrowser.directory",
  };
}

const formSpec = [
  "Client:\talpha",
  "",
  "Owner:\talice",
  "",
  "Root:\t/work/alpha",
  "",
  "View:",
  "\t//depot/other/... //alpha/other/...",
  "",
].join("\n");

describe("depot browser lazy loading", () => {
  it("starts every depot and directory collapsed", async () => {
    // Unit fixture, not live p4 output.
    const p4 = new RecordingP4((args) => {
      if (args.join(" ") === "-ztag depots") {
        return { code: 0, stderr: "", stdout: ["... name depot", "", "... name spec", ""].join("\n") };
      }
      if (args.join(" ") === "-ztag dirs //depot/*") {
        return { code: 0, stderr: "", stdout: ["... dir //depot/app", ""].join("\n") };
      }
      if (args.join(" ") === "-ztag files //depot/*") {
        return { code: 0, stderr: "", stdout: ["... depotFile //depot/readme.md", ""].join("\n") };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    const roots = await loadDepotRoots(p4);
    assert.equal(roots.ok, true);
    for (const node of roots.nodes) {
      assert.equal(node.collapsible, "collapsed");
      assert.notEqual(node.collapsible, "expanded");
    }
    const children = await loadDepotChildren(p4, "//depot");
    assert.equal(children.ok, true);
    const dir = children.nodes.find((node) => node.kind === "directory");
    const file = children.nodes.find((node) => node.kind === "file");
    assert.equal(dir?.collapsible, "collapsed");
    assert.equal(file?.collapsible, "none");
  });

  it("fetches no dirs or files until a node is expanded", async () => {
    const p4 = new RecordingP4((args) => {
      if (args.join(" ") === "-ztag depots") {
        return { code: 0, stderr: "", stdout: ["... name depot", ""].join("\n") };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    await loadDepotRoots(p4);
    assert.deepEqual(p4.calls.map((call) => call.args), [["-ztag", "depots"]]);
    assert.equal(hasVerb(p4, "dirs"), false);
    assert.equal(hasVerb(p4, "files"), false);
  });

  it("does not preload sibling depots or grandchild paths", async () => {
    const p4 = new RecordingP4((args) => {
      const key = args.join(" ");
      if (key === "-ztag depots") {
        // Unit fixture, not live p4 output.
        return {
          code: 0,
          stderr: "",
          stdout: ["... name alpha", "", "... name beta", ""].join("\n"),
        };
      }
      if (key === "-ztag dirs //alpha/*") {
        return { code: 0, stderr: "", stdout: ["... dir //alpha/app", ""].join("\n") };
      }
      if (key === "-ztag files //alpha/*") {
        return { code: 0, stderr: "", stdout: "" };
      }
      throw new Error(`unexpected p4 ${key}`);
    });
    await loadDepotRoots(p4);
    await loadDepotChildren(p4, "//alpha");
    const joined = callArgs(p4).map((args) => args.join(" "));
    assert.ok(joined.some((line) => line.includes("dirs") && line.includes("//alpha/*")));
    assert.ok(joined.some((line) => line.includes("files") && line.includes("//alpha/*")));
    assert.equal(
      joined.some((line) => line.includes("//beta/*") || line.includes("//alpha/app/*") || line.includes("...")),
      false,
    );
  });

  it("expanding one directory fetches only that level", async () => {
    const p4 = new RecordingP4((args) => {
      const key = args.join(" ");
      if (key === "-ztag dirs //alpha/app/*") {
        return { code: 0, stderr: "", stdout: ["... dir //alpha/app/lib", ""].join("\n") };
      }
      if (key === "-ztag files //alpha/app/*") {
        return { code: 0, stderr: "", stdout: "" };
      }
      throw new Error(`unexpected p4 ${key}`);
    });
    await loadDepotChildren(p4, "//alpha/app");
    const joined = callArgs(p4).map((args) => args.join(" "));
    assert.ok(joined.includes("-ztag dirs //alpha/app/*"));
    assert.ok(joined.includes("-ztag files //alpha/app/*"));
    assert.equal(
      joined.some((line) => line.includes("//alpha/app/lib/*")),
      false,
    );
  });

  it("getTreeItem or node decoration does not spawn p4", async () => {
    const p4 = new RecordingP4(() => {
      throw new Error("p4 should not run");
    });
    const node = depotNode("depot", "//depot");
    const described = describeDepotNode(node);
    assert.equal(described.label, "depot");
    assert.equal(described.collapsible, "collapsed");
    assert.equal(p4.calls.length, 0);
  });
});

describe("p4 depots root population", () => {
  it("parses depot names from a labeled unit fixture of p4 -ztag depots", () => {
    // Unit fixture, not live p4 output.
    const stdout = ["... name depot", "", "... name spec", ""].join("\n");
    assert.deepEqual(parseDepotNames(stdout), ["depot", "spec"]);
  });

  it("lists every depot as a top-level expandable folder named exactly as the server gave it", async () => {
    const p4 = new RecordingP4(() => ({
      code: 0,
      stderr: "",
      stdout: ["... name depot", "", "... name spec", ""].join("\n"),
    }));
    const result = await loadDepotRoots(p4);
    assert.equal(result.ok, true);
    assert.deepEqual(
      result.nodes.map((node) => ({
        kind: node.kind,
        label: node.label,
        contextValue: node.contextValue,
        depotPath: node.depotPath,
      })),
      [
        { kind: "depot", label: "depot", contextValue: "perforce.depotBrowser.depot", depotPath: "//depot" },
        { kind: "depot", label: "spec", contextValue: "perforce.depotBrowser.depot", depotPath: "//spec" },
      ],
    );
  });

  it("keeps depot order from the server listing", async () => {
    const p4 = new RecordingP4(() => ({
      code: 0,
      stderr: "",
      stdout: ["... name zebra", "", "... name apple", ""].join("\n"),
    }));
    const result = await loadDepotRoots(p4);
    assert.deepEqual(
      result.nodes.map((node) => node.label),
      ["zebra", "apple"],
    );
  });

  it("does not treat Client Map View lines as depot roots", async () => {
    const p4 = new RecordingP4((args) => {
      if (args.includes("client") || args.includes("where")) {
        throw new Error("must not read client View");
      }
      return { code: 0, stderr: "", stdout: ["... name depot", ""].join("\n") };
    });
    const result = await loadDepotRoots(p4);
    assert.equal(result.ok, true);
    assert.equal(result.nodes.every((node) => node.kind === "depot"), true);
    assert.equal(
      result.nodes.some((node) => node.depotPath.startsWith("//client")),
      false,
    );
  });
});

describe("per-level dirs and files", () => {
  it("expands a depot with one-level dirs and files globs", async () => {
    const p4 = new RecordingP4((args) => {
      if (args.includes("dirs") || args.includes("files")) {
        assert.equal(args.some((arg) => arg.includes("...")), false);
        return { code: 0, stderr: "", stdout: "" };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    await loadDepotChildren(p4, "//depot");
    const joined = callArgs(p4).map((args) => args.join(" "));
    assert.ok(joined.includes("-ztag dirs //depot/*"));
    assert.ok(joined.includes("-ztag files //depot/*"));
  });

  it("places directories and files as siblings of that level", async () => {
    // Unit fixture, not live p4 output.
    const p4 = new RecordingP4((args) => {
      if (args.includes("dirs")) {
        return {
          code: 0,
          stderr: "",
          stdout: ["... dir //depot/app", "", "... dir //depot/lib", ""].join("\n"),
        };
      }
      if (args.includes("files")) {
        return { code: 0, stderr: "", stdout: ["... depotFile //depot/readme.md", ""].join("\n") };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    const result = await loadDepotChildren(p4, "//depot");
    assert.deepEqual(
      result.nodes.map((node) => node.label),
      ["app", "lib", "readme.md"],
    );
    assert.equal(result.nodes[0]?.kind, "directory");
    assert.equal(result.nodes[1]?.kind, "directory");
    assert.equal(result.nodes[2]?.kind, "file");
  });

  it("directory labels are the last path segment, files keep the file name", () => {
    assert.equal(parseDirPaths("... dir //depot/app\n")[0], "//depot/app");
    const dir = depotNode("directory", "//depot/app");
    const file = depotNode("file", "//depot/app/readme.md");
    assert.equal(describeDepotNode(dir).label, "app");
    assert.equal(describeDepotNode(file).label, "readme.md");
  });

  it("never issues a recursive files or dirs query", async () => {
    const p4 = new RecordingP4(() => ({ code: 0, stderr: "", stdout: "" }));
    await loadDepotChildren(p4, "//depot");
    await loadDepotChildren(p4, "//depot/app");
    for (const call of p4.calls) {
      assert.equal(
        call.args.some((arg) => arg === "..." || arg.includes("/...")),
        false,
        `recursive path in ${call.args.join(" ")}`,
      );
    }
  });

  it("expanding a nested directory uses that directory's path only", async () => {
    const p4 = new RecordingP4(() => ({ code: 0, stderr: "", stdout: "" }));
    await loadDepotChildren(p4, "//depot/app");
    const joined = callArgs(p4).map((args) => args.join(" "));
    assert.ok(joined.every((line) => line.includes("//depot/app/*")));
    assert.equal(joined.some((line) => line === "-ztag dirs //depot/*"), false);
  });
});

describe("depot browser commands", () => {
  it("syncs a directory through an explicit depot folder path", async () => {
    const p4 = new RecordingP4(() => ({ code: 0, stderr: "", stdout: "" }));
    await syncDepotNode(p4, depotNode("directory", "//depot/app"), "alpha");
    const call = p4.calls[0];
    assert.ok(call);
    assert.ok(call.args.includes("sync"));
    const paths = [...call.args, call.stdin ?? ""].join(" ");
    assert.match(paths, /\/\/depot\/app\/\.\.\./);
    await assert.rejects(
      () => syncDepotNode(p4, { ...depotNode("directory", "//depot/app"), depotPath: "" }, "alpha"),
      /Sync requires an explicit path/,
    );
  });

  it("syncs a file through an explicit depot file path", async () => {
    const p4 = new RecordingP4(() => ({ code: 0, stderr: "", stdout: "" }));
    await syncDepotNode(p4, depotNode("file", "//depot/app/readme.md"), "alpha");
    const call = p4.calls[0];
    const paths = [...(call?.args ?? []), call?.stdin ?? ""].join(" ");
    assert.match(paths, /\/\/depot\/app\/readme\.md/);
    assert.equal(paths.includes("..."), false);
  });

  it("add to map view writes a View include for the selected depot path", async () => {
    const p4 = new RecordingP4((args) => {
      if (args[0] === "client" && args[1] === "-o") {
        return { code: 0, stdout: formSpec, stderr: "" };
      }
      if (args[0] === "client" && args[1] === "-i") {
        return { code: 0, stdout: "Client alpha saved.", stderr: "" };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    const client = {
      name: "alpha",
      roots: ["/work/alpha"],
      view: ["//depot/other/... //alpha/other/..."],
    };
    const directory = await addDepotPathToMap({
      p4,
      node: depotNode("directory", "//depot/app"),
      client,
      explorerFolders: ["/work/alpha"],
      clients: [client],
    });
    assert.equal(directory.ok, true);
    const write = p4.calls.find((call) => call.args[0] === "client" && call.args[1] === "-i");
    assert.ok(write?.stdin?.includes("//depot/app/... //alpha/app/..."));

    p4.calls = [];
    const file = await addDepotPathToMap({
      p4,
      node: depotNode("file", "//depot/app/readme.md"),
      client: { ...client, view: ["//depot/other/... //alpha/other/..."] },
      explorerFolders: ["/work/alpha"],
      clients: [client],
    });
    assert.equal(file.ok, true);
    const fileWrite = p4.calls.find((call) => call.args[1] === "-i");
    assert.ok(fileWrite?.stdin?.includes("//depot/app/readme.md //alpha/app/readme.md"));

    const stream = await addDepotPathToMap({
      p4,
      node: depotNode("directory", "//depot/app"),
      client: { ...client, stream: "//streams/main" },
      explorerFolders: ["/work/alpha"],
      clients: [{ ...client, stream: "//streams/main" }],
    });
    assert.equal(stream.ok, false);
  });

  it("remove from map view updates the client View through saveClientView", async () => {
    const mapped = {
      name: "alpha",
      roots: ["/work/alpha"],
      view: ["//depot/other/... //alpha/other/...", "//depot/app/... //alpha/app/..."],
    };
    const p4 = new RecordingP4((args) => {
      if (args[0] === "client" && args[1] === "-o") {
        return {
          code: 0,
          stdout: formSpec.replace(
            "\t//depot/other/... //alpha/other/...",
            "\t//depot/other/... //alpha/other/...\n\t//depot/app/... //alpha/app/...",
          ),
          stderr: "",
        };
      }
      if (args[0] === "client" && args[1] === "-i") {
        return { code: 0, stdout: "Client alpha saved.", stderr: "" };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    const removed = await removeDepotPathFromMap({
      p4,
      node: depotNode("directory", "//depot/app"),
      client: mapped,
      explorerFolders: ["/work/alpha"],
      clients: [mapped],
    });
    assert.equal(removed.ok, true);
    const write = p4.calls.find((call) => call.args[1] === "-i");
    assert.ok(write);
    assert.equal(write.stdin?.includes("//depot/app/... //alpha/app/..."), false);

    const missing = await removeDepotPathFromMap({
      p4,
      node: depotNode("directory", "//depot/missing"),
      client: mapped,
      explorerFolders: ["/work/alpha"],
      clients: [mapped],
    });
    assert.equal(missing.ok, false);
    const writesAfter = p4.calls.filter((call) => call.args[1] === "-i").length;
    assert.equal(writesAfter, 1);
  });
});

describe("file history", () => {
  it("runs p4 -ztag filelog for a file node", async () => {
    // Unit fixture, not live p4 output.
    const stdout = [
      "... depotFile //depot/app/readme.md",
      "... rev 3",
      "... change 1842",
      "... user alice",
      "... desc Fix login",
      "",
    ].join("\n");
    const p4 = new RecordingP4((args) => {
      assert.deepEqual(args, ["-ztag", "filelog", "//depot/app/readme.md"]);
      return { code: 0, stderr: "", stdout };
    });
    const result = await loadFileHistory(p4, depotNode("file", "//depot/app/readme.md"));
    assert.equal(result.ok, true);
    assert.equal(result.entries[0]?.revision, "3");
    assert.equal(result.entries[0]?.change, "1842");
    assert.equal(result.entries[0]?.user, "alice");
    assert.equal(result.entries[0]?.description, "Fix login");
    assert.deepEqual(parseFilelog(stdout)[0]?.depotFile, "//depot/app/readme.md");
  });

  it("refuses file history for a directory or depot node without calling p4", async () => {
    const p4 = new RecordingP4(() => {
      throw new Error("p4 should not run");
    });
    const directory = await loadFileHistory(p4, depotNode("directory", "//depot/app"));
    const depot = await loadFileHistory(p4, depotNode("depot", "//depot"));
    assert.equal(directory.ok, false);
    assert.equal(depot.ok, false);
    assert.equal(hasVerb(p4, "filelog"), false);
    assert.equal(p4.calls.length, 0);
  });
});

describe("empty depots", () => {
  it("returns an empty root list when p4 depots has no records", async () => {
    const p4 = new RecordingP4(() => ({ code: 0, stderr: "", stdout: "" }));
    const result = await loadDepotRoots(p4);
    assert.equal(result.ok, true);
    assert.deepEqual(result.nodes, []);
    assert.equal(hasVerb(p4, "dirs"), false);
    assert.equal(hasVerb(p4, "files"), false);
  });

  it("expands a depot with no dirs and no files to an empty child list", async () => {
    const p4 = new RecordingP4(() => ({ code: 0, stderr: "", stdout: "" }));
    const result = await loadDepotChildren(p4, "//empty");
    assert.equal(result.ok, true);
    assert.deepEqual(result.nodes, []);
  });

  it("does not treat a depot with only files as empty", async () => {
    const p4 = new RecordingP4((args) => {
      if (args.includes("dirs")) {
        return { code: 0, stderr: "", stdout: "" };
      }
      if (args.includes("files")) {
        return { code: 0, stderr: "", stdout: ["... depotFile //depot/only.md", ""].join("\n") };
      }
      throw new Error(`unexpected p4 ${args.join(" ")}`);
    });
    const result = await loadDepotChildren(p4, "//depot");
    assert.equal(result.nodes.length, 1);
    assert.equal(result.nodes[0]?.kind, "file");
    assert.equal(result.nodes[0]?.label, "only.md");
  });
});

describe("permission errors", () => {
  it("surfaces a failed p4 depots permission error and leaves the root empty", async () => {
    // Unit fixture, not live p4 output.
    const stderr = "You don't have permission for operation on file //secret/.";
    const p4 = new RecordingP4(() => ({ code: 1, stdout: "", stderr }));
    const result = await loadDepotRoots(p4);
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.message, stderr);
    assert.deepEqual(result.nodes, []);
    assert.equal(hasVerb(p4, "dirs"), false);
    assert.equal(hasVerb(p4, "files"), false);
  });

  it("surfaces a failed dirs or files permission error for that expand and does not invent children", async () => {
    const stderr = "You don't have permission for operation on file //secret/.";
    const p4 = new RecordingP4(() => ({ code: 1, stdout: "", stderr }));
    const result = await loadDepotChildren(p4, "//secret");
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.deepEqual(result.nodes, []);
    assert.match(result.message, /permission/);
  });

  it("keeps other depots loadable when one expand is denied", async () => {
    const p4 = new RecordingP4((args) => {
      const key = args.join(" ");
      if (key === "-ztag depots") {
        return { code: 0, stderr: "", stdout: ["... name public", "", "... name secret", ""].join("\n") };
      }
      if (key.includes("//secret/")) {
        return {
          code: 1,
          stdout: "",
          stderr: "You don't have permission for operation on file //secret/.",
        };
      }
      if (key === "-ztag dirs //public/*") {
        return { code: 0, stderr: "", stdout: ["... dir //public/app", ""].join("\n") };
      }
      if (key === "-ztag files //public/*") {
        return { code: 0, stderr: "", stdout: "" };
      }
      throw new Error(`unexpected p4 ${key}`);
    });
    const roots = await loadDepotRoots(p4);
    assert.deepEqual(
      roots.nodes.map((node) => node.label),
      ["public", "secret"],
    );
    const denied = await loadDepotChildren(p4, "//secret");
    assert.equal(denied.ok, false);
    const allowed = await loadDepotChildren(p4, "//public");
    assert.equal(allowed.ok, true);
    assert.equal(allowed.nodes[0]?.label, "app");
  });
});

describe("missing p4 CLI", () => {
  it("maps an ENOENT throw from p4 depots to the missing CLI message", async () => {
    const p4 = new RecordingP4(() => {
      throw new Error("spawn p4 ENOENT");
    });
    const result = await loadDepotRoots(p4);
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.reason, "p4-missing");
    assert.equal(result.message, P4_CLI_MISSING_MESSAGE);
    assert.equal(result.message, "The p4 CLI was not found on this Linux host.");
  });

  it("does not call dirs, files, or filelog after the CLI is missing", async () => {
    const p4 = new RecordingP4(() => {
      throw new Error("spawn p4 ENOENT");
    });
    await loadDepotRoots(p4);
    assert.equal(hasVerb(p4, "dirs"), false);
    assert.equal(hasVerb(p4, "files"), false);
    assert.equal(hasVerb(p4, "filelog"), false);
    assert.ok(p4.calls.length <= 1);
  });

  it("maps ENOENT on first expand the same way", async () => {
    const p4 = new RecordingP4(() => {
      throw new Error("spawn p4 ENOENT");
    });
    const result = await loadDepotChildren(p4, "//depot");
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.reason, "p4-missing");
    assert.equal(result.message, "The p4 CLI was not found on this Linux host.");
  });
});

describe("depot browser non-goals", () => {
  it("sync, map, and filelog helpers never spawn merge, integrate, copy, or branch", async () => {
    const p4 = new RecordingP4((args) => {
      if (args.includes("depots")) {
        return { code: 0, stderr: "", stdout: ["... name depot", ""].join("\n") };
      }
      if (args.includes("dirs") || args.includes("files") || args.includes("filelog") || args.includes("sync")) {
        return { code: 0, stderr: "", stdout: "" };
      }
      if (args[0] === "client") {
        return { code: 0, stdout: formSpec, stderr: "" };
      }
      return { code: 0, stdout: "", stderr: "" };
    });
    const client = {
      name: "alpha",
      roots: ["/work/alpha"],
      view: ["//depot/other/... //alpha/other/..."],
    };
    await loadDepotRoots(p4);
    await loadDepotChildren(p4, "//depot");
    await syncDepotNode(p4, depotNode("directory", "//depot/app"), "alpha");
    await addDepotPathToMap({
      p4,
      node: depotNode("directory", "//depot/lib"),
      client,
      explorerFolders: ["/work/alpha"],
      clients: [client],
    });
    await removeDepotPathFromMap({
      p4,
      node: depotNode("directory", "//depot/other"),
      client: { ...client, view: ["//depot/other/... //alpha/other/...", "//depot/app/... //alpha/app/..."] },
      explorerFolders: ["/work/alpha"],
      clients: [client],
    });
    await loadFileHistory(p4, depotNode("file", "//depot/app/readme.md"));
    const allowed = new Set(["depots", "dirs", "files", "filelog", "sync", "client", "where", "-ztag", "-x", "-", "-o", "-i"]);
    for (const call of p4.calls) {
      for (const arg of call.args) {
        if (arg.startsWith("-") || arg.startsWith("//") || arg === "-") {
          continue;
        }
        assert.equal(
          /^(merge|integrate|copy|branch|populate)$/i.test(arg),
          false,
          `forbidden verb ${arg}`,
        );
        if (!allowed.has(arg) && !arg.startsWith("alpha")) {
          assert.ok(
            ["depots", "dirs", "files", "filelog", "sync", "client", "where"].includes(arg) ||
              arg === "alpha",
          );
        }
      }
    }
  });
});

