import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { join } from "node:path";

type CommandContribution = {
  command: string;
  title: string;
};

type MenuContribution = {
  command?: string;
  when?: string;
  group?: string;
};

const manifest = JSON.parse(readFileSync(join(__dirname, "../../package.json"), "utf8")) as {
  contributes: {
    commands: CommandContribution[];
    viewsContainers: { activitybar: { id: string; title: string }[] };
    views: Record<string, { id: string; name: string }[]>;
    menus: Record<string, MenuContribution[]>;
  };
};

const extension = readFileSync(join(__dirname, "../../src/extension.ts"), "utf8");

const depotCommands = [
  { command: "perforce.depotBrowser.sync", title: "Sync" },
  { command: "perforce.depotBrowser.addToMap", title: "Add to map view" },
  { command: "perforce.depotBrowser.removeFromMap", title: "Remove from map view" },
  { command: "perforce.depotBrowser.fileHistory", title: "File history" },
] as const;

describe("package.json depot browser menus", () => {
  it("registers Sync, Add to map view, Remove from map view, and File history command IDs", () => {
    for (const expected of depotCommands) {
      const found = manifest.contributes.commands.find((item) => item.command === expected.command);
      assert.equal(found?.title, expected.title, expected.command);
    }
  });

  it("binds those four commands on view/item/context for the depot browser", () => {
    const menus = manifest.contributes.menus["view/item/context"] ?? [];
    for (const expected of depotCommands) {
      const rows = menus.filter((item) => item.command === expected.command);
      assert.ok(rows.length > 0, expected.command);
      assert.ok(rows.every((item) => item.when?.includes("view == perforce.depotBrowser")));
    }
  });

  it("shows Sync, Add to map view, and Remove from map view on depot, directory, and file nodes", () => {
    const menus = manifest.contributes.menus["view/item/context"] ?? [];
    for (const command of [
      "perforce.depotBrowser.sync",
      "perforce.depotBrowser.addToMap",
      "perforce.depotBrowser.removeFromMap",
    ]) {
      const when = menus
        .filter((item) => item.command === command)
        .map((item) => item.when ?? "")
        .join(" ");
      assert.match(when, /viewItem == perforce\.depotBrowser\.depot/);
      assert.match(when, /viewItem == perforce\.depotBrowser\.directory/);
      assert.match(when, /viewItem == perforce\.depotBrowser\.file/);
    }
  });

  it("shows File history in the manifest only for file viewItems", () => {
    const menus = manifest.contributes.menus["view/item/context"] ?? [];
    const rows = menus.filter((item) => item.command === "perforce.depotBrowser.fileHistory");
    assert.ok(rows.length > 0);
    for (const row of rows) {
      assert.match(row.when ?? "", /viewItem == perforce\.depotBrowser\.file/);
      assert.equal((row.when ?? "").includes("viewItem == perforce.depotBrowser.depot"), false);
      assert.equal((row.when ?? "").includes("viewItem == perforce.depotBrowser.directory"), false);
    }
  });
});

describe("package.json depot browser view", () => {
  it("contributes a Depot sidebar view separate from Client Map", () => {
    const containers = manifest.contributes.viewsContainers.activitybar;
    assert.ok(containers.some((item) => item.id === "perforceDepotBrowser"));
    assert.ok(containers.some((item) => item.id === "perforceClientMap"));
    const depotViews = manifest.contributes.views.perforceDepotBrowser ?? [];
    assert.ok(depotViews.some((item) => item.id === "perforce.depotBrowser" && item.name === "Depot"));
    const mapViews = manifest.contributes.views.perforceClientMap ?? [];
    assert.ok(mapViews.some((item) => item.id === "perforce.clientMap"));
  });

  it("does not register the depot tree on the Client Map view id", () => {
    assert.match(extension, /registerTreeDataProvider\("perforce\.depotBrowser"/);
    const extra = [...extension.matchAll(/registerTreeDataProvider\("perforce\.clientMap"/g)];
    assert.equal(extra.length, 1);
    const titleMenus = manifest.contributes.menus["view/title"] ?? [];
    assert.ok(
      titleMenus
        .filter((item) => item.command?.startsWith("perforce.clientMap."))
        .every((item) => item.when?.includes("view == perforce.clientMap")),
    );
    const itemMenus = manifest.contributes.menus["view/item/context"] ?? [];
    assert.ok(
      itemMenus
        .filter((item) => item.command?.startsWith("perforce.depotBrowser."))
        .every((item) => item.when?.includes("view == perforce.depotBrowser")),
    );
  });

  it("keeps depot browser item menus off SCM and Explorer unless this plan adds them", () => {
    const scm = manifest.contributes.menus["scm/resourceState/context"] ?? [];
    const explorer = manifest.contributes.menus["explorer/context"] ?? [];
    assert.equal(
      scm.some((item) => item.command?.startsWith("perforce.depotBrowser.")),
      false,
    );
    assert.equal(
      explorer.some((item) => item.command?.startsWith("perforce.depotBrowser.")),
      false,
    );
  });

  it("does not hide Client Map title actions", () => {
    const titleMenus = manifest.contributes.menus["view/title"] ?? [];
    for (const command of [
      "perforce.clientMap.refresh",
      "perforce.clientMap.addDirectory",
      "perforce.clientMap.addFile",
    ]) {
      const row = titleMenus.find((item) => item.command === command);
      assert.ok(row, command);
      assert.match(row?.when ?? "", /view == perforce\.clientMap/);
    }
  });
});

describe("depot browser non-goals", () => {
  it("does not contribute merge, integrate, copy file, or branch file commands", () => {
    const depotBrowser = manifest.contributes.commands.filter((item) =>
      item.command.startsWith("perforce.depotBrowser."),
    );
    for (const item of depotBrowser) {
      assert.equal(/merge|integrate|copyFile|copy\.file|branchFile|branch\.file/i.test(item.command), false);
      assert.equal(/^(Merge|Integrate|Copy File|Branch File)$/i.test(item.title), false);
    }
    assert.ok(manifest.contributes.commands.some((item) => item.command === "perforce.resolveMerge"));
  });

  it("does not add those actions to depot browser menus", () => {
    const menus = manifest.contributes.menus["view/item/context"] ?? [];
    const depotRows = menus.filter((item) => item.when?.includes("view == perforce.depotBrowser"));
    const allowed = new Set(depotCommands.map((item) => item.command));
    for (const row of depotRows) {
      if (!row.command) {
        continue;
      }
      assert.ok(allowed.has(row.command as (typeof depotCommands)[number]["command"]), row.command);
      assert.equal(/merge|integrate|copy|branch/i.test(row.command), false);
    }
  });
});
