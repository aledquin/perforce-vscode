import type { ClientMapping } from "../discovery/assignProviders";
import { saveClientView, type SaveClientViewResult } from "../clientMap/saveClientView";
import { addDirectoryMapping, addFileMapping, removeMapping } from "../clientMap/viewEdits";
import type { P4Result, P4Runner } from "../p4/p4Cli";
import { buildSyncArgs, sync } from "../services/syncService";
import { parseFilelog, type FilelogEntry } from "./parseDepot";
import type { DepotNode } from "./treeModel";

export type DepotMapResult = SaveClientViewResult | { ok: false; refresh: false; reason: string };

export type FileHistoryResult =
  | { ok: true; entries: FilelogEntry[] }
  | { ok: false; reason: string; message?: string; entries: FilelogEntry[] };

export function syncPathForNode(node: DepotNode): string {
  const depotPath = node.depotPath.trim();
  if (!depotPath) {
    return "";
  }
  if (node.kind === "file") {
    return depotPath;
  }
  return depotPath.endsWith("/...") ? depotPath : `${depotPath.replace(/\/+$/, "")}/...`;
}

export async function syncDepotNode(p4: P4Runner, node: DepotNode, client: string): Promise<P4Result> {
  const path = syncPathForNode(node);
  buildSyncArgs([path]);
  return sync(p4, client, [path]);
}

export function localPathForDepotNode(client: ClientMapping, node: DepotNode): string {
  const depotPath = node.depotPath.replace(/\/+$/, "").replace(/\/\.\.\.$/, "");
  const withoutPrefix = depotPath.replace(/^\/\//, "");
  const slash = withoutPrefix.indexOf("/");
  const relative = slash === -1 ? "" : withoutPrefix.slice(slash + 1);
  const root = client.roots[0] ?? "";
  return relative ? `${root}/${relative}` : root;
}

export async function addDepotPathToMap(input: {
  p4: P4Runner;
  node: DepotNode;
  client: ClientMapping;
  explorerFolders: string[];
  clients: ClientMapping[];
}): Promise<DepotMapResult> {
  const localPath = localPathForDepotNode(input.client, input.node);
  const edited =
    input.node.kind === "file"
      ? addFileMapping(input.client, localPath, input.node.depotPath)
      : addDirectoryMapping(input.client, localPath, input.node.depotPath);
  if (!edited.ok) {
    return { ok: false, refresh: false, reason: edited.reason };
  }
  if (edited.noop) {
    return { ok: true, refresh: true, spec: "" };
  }
  return saveClientView({
    p4: input.p4,
    clientName: input.client.name,
    nextView: edited.view,
    explorerFolders: input.explorerFolders,
    clients: input.clients.map((client) =>
      client.name === input.client.name ? { ...client, view: edited.view } : client,
    ),
  });
}

export async function removeDepotPathFromMap(input: {
  p4: P4Runner;
  node: DepotNode;
  client: ClientMapping;
  explorerFolders: string[];
  clients: ClientMapping[];
}): Promise<DepotMapResult> {
  const localPath = localPathForDepotNode(input.client, input.node);
  const edited = removeMapping(input.client, localPath);
  if (!edited.ok) {
    return { ok: false, refresh: false, reason: edited.reason };
  }
  return saveClientView({
    p4: input.p4,
    clientName: input.client.name,
    nextView: edited.view,
    explorerFolders: input.explorerFolders,
    clients: input.clients.map((client) =>
      client.name === input.client.name ? { ...client, view: edited.view } : client,
    ),
  });
}

export async function loadFileHistory(p4: P4Runner, node: DepotNode): Promise<FileHistoryResult> {
  if (node.kind !== "file") {
    return { ok: false, reason: "not-a-file", entries: [] };
  }
  try {
    const result = await p4.run(["-ztag", "filelog", node.depotPath]);
    if (result.code !== 0) {
      return {
        ok: false,
        reason: "filelog-failed",
        message: (result.stderr || result.stdout).trim(),
        entries: [],
      };
    }
    return { ok: true, entries: parseFilelog(result.stdout) };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    if (raw.includes("ENOENT")) {
      return {
        ok: false,
        reason: "p4-missing",
        message: "The p4 CLI was not found on this Linux host.",
        entries: [],
      };
    }
    return { ok: false, reason: "error", message: raw, entries: [] };
  }
}
