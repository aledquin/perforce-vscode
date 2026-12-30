import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { join } from "node:path";

type CommandContribution = {
  command: string;
  title: string;
  icon?: string | { light: string; dark: string };
  category?: string;
};

type MenuContribution = {
  command: string;
  when?: string;
  group?: string;
};

const manifest = JSON.parse(readFileSync(join(__dirname, "../../package.json"), "utf8")) as {
  contributes: {
    commands: CommandContribution[];
    menus: Record<string, MenuContribution[]>;
  };
};

describe("SCM file and changelist actions", () => {
  it("gives every inline file and changelist action an icon", () => {
    const commands = new Map(manifest.contributes.commands.map((item) => [item.command, item]));
    const inline = [
      ...(manifest.contributes.menus["scm/resourceState/context"] ?? []),
      ...(manifest.contributes.menus["scm/resourceGroup/context"] ?? []),
    ].filter((item) => item.group?.startsWith("inline"));

    assert.ok(inline.length > 0);
    for (const item of inline) {
      const command = commands.get(item.command);
      assert.ok(command?.icon, `${item.command} needs an icon for the inline button`);
    }
  });

  it("keeps pending actions off shelved groups and shelf actions on shelves", () => {
    const groupMenus = manifest.contributes.menus["scm/resourceGroup/context"] ?? [];
    const submit = groupMenus.filter((item) => item.command === "perforce.submit");
    const unshelve = groupMenus.filter((item) => item.command === "perforce.unshelve");

    assert.ok(
      submit.every(
        (item) =>
          item.when?.includes("scmResourceGroupState == pending") &&
          item.when.includes("scmResourceGroupState == default"),
      ),
    );
    assert.ok(unshelve.every((item) => item.when?.includes("scmResourceGroupState == shelved")));
  });
});
