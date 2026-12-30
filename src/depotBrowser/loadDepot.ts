import type { P4Runner } from "../p4/p4Cli";
import { parseDepotNames, parseDirPaths, parseFilePaths } from "./parseDepot";
import { childNodesFromListing, depotRootNode, type DepotNode } from "./treeModel";

export const P4_CLI_MISSING_MESSAGE = "The p4 CLI was not found on this Linux host.";

export type DepotLoadResult =
  | { ok: true; nodes: DepotNode[] }
  | { ok: false; reason: string; message: string; nodes: DepotNode[] };

export async function loadDepotRoots(p4: P4Runner): Promise<DepotLoadResult> {
  try {
    const result = await p4.run(["-ztag", "depots"]);
    if (result.code !== 0) {
      return {
        ok: false,
        reason: "permission",
        message: (result.stderr || result.stdout).trim(),
        nodes: [],
      };
    }
    return { ok: true, nodes: parseDepotNames(result.stdout).map(depotRootNode) };
  } catch (error) {
    return failedLoad(error);
  }
}

export async function loadDepotChildren(p4: P4Runner, depotPath: string): Promise<DepotLoadResult> {
  const glob = `${depotPath.replace(/\/+$/, "")}/*`;
  try {
    const dirsResult = await p4.run(["-ztag", "dirs", glob]);
    const filesResult = await p4.run(["-ztag", "files", glob]);
    if (dirsResult.code !== 0 || filesResult.code !== 0) {
      const failed = dirsResult.code !== 0 ? dirsResult : filesResult;
      return {
        ok: false,
        reason: "permission",
        message: (failed.stderr || failed.stdout).trim(),
        nodes: [],
      };
    }
    return {
      ok: true,
      nodes: childNodesFromListing(parseDirPaths(dirsResult.stdout), parseFilePaths(filesResult.stdout)),
    };
  } catch (error) {
    return failedLoad(error);
  }
}

function failedLoad(error: unknown): DepotLoadResult {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes("ENOENT")) {
    return { ok: false, reason: "p4-missing", message: P4_CLI_MISSING_MESSAGE, nodes: [] };
  }
  return { ok: false, reason: "error", message: raw, nodes: [] };
}
