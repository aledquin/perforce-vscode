import type { ClientMapping } from "../discovery/assignProviders";
import { parseZtagRecords } from "../p4/parseClients";
import type { P4Runner } from "../p4/p4Cli";
import { coveringInclude, deriveDepotFromParent } from "./viewEdits";

export type DepotPathResolution =
  | { ok: true; depotPath: string; source: "where" | "parent" }
  | { ok: false; promptDefault?: string };

export async function resolveDepotPath(
  p4: P4Runner,
  client: ClientMapping,
  localPath: string,
  directory: boolean,
): Promise<DepotPathResolution> {
  const where = await depotPathFromWhere(p4, client.name, localPath);
  if (where) {
    return { ok: true, depotPath: directory ? asDirectoryDepot(where) : stripDir(where), source: "where" };
  }
  const parent = coveringInclude(client, localPath);
  const derived = parent ? deriveDepotFromParent(parent, localPath) : undefined;
  if (derived) {
    return {
      ok: true,
      depotPath: directory ? asDirectoryDepot(derived) : stripDir(derived),
      source: "parent",
    };
  }
  return { ok: false, promptDefault: derived };
}

async function depotPathFromWhere(
  p4: P4Runner,
  clientName: string,
  localPath: string,
): Promise<string | undefined> {
  try {
    const result = await p4.run(["-ztag", "where", localPath], { client: clientName });
    if (result.code !== 0) {
      return undefined;
    }
    const record = parseZtagRecords(result.stdout)[0];
    const depot = record?.depotFile?.[0];
    return depot && depot.startsWith("//") ? depot : undefined;
  } catch {
    return undefined;
  }
}

function asDirectoryDepot(path: string): string {
  return path.endsWith("/...") ? path : `${stripDir(path)}/...`;
}

function stripDir(path: string): string {
  return path.endsWith("/...") ? path.slice(0, -4) : path;
}
