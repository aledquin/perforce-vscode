import * as fs from "node:fs";
import type { P4Runner } from "../p4/p4Cli";
import { parseZtagRecords } from "../p4/parseClients";

export type FileState = "untracked" | "depot" | "opened" | "unresolved" | "unknown";

export async function readFileState(
  p4: P4Runner,
  client: string,
  filePath: string,
): Promise<FileState> {
  const result = await p4.run(["-ztag", "fstat", filePath], { client });
  const record = parseZtagRecords(result.stdout)[0];
  if (record) {
    if (record.unresolved) {
      return "unresolved";
    }
    if (record.action?.[0]) {
      return "opened";
    }
    if (record.depotFile?.[0] || record.headRev?.[0] || record.haveRev?.[0]) {
      return "depot";
    }
  }
  if (isMissingDepotFile(`${result.stderr}\n${result.stdout}`) && localFileExists(filePath)) {
    return "untracked";
  }
  return "unknown";
}

function isMissingDepotFile(message: string): boolean {
  return /no such file/i.test(message);
}

function localFileExists(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

export async function openFiles(
  p4: P4Runner,
  client: string,
  action: "add" | "edit" | "delete",
  files: string[],
  changelist: string,
): Promise<void> {
  const args = changelist === "default" ? [action, ...files] : [action, "-c", changelist, ...files];
  const result = await p4.run(args, { client });
  if (result.code !== 0) {
    throw new Error(result.stderr.trim() || result.stdout.trim() || `p4 ${action} failed`);
  }
}

export async function revertFiles(
  p4: P4Runner,
  client: string,
  files: string[],
): Promise<void> {
  const result = await p4.run(["revert", ...files], { client });
  if (result.code !== 0) {
    throw new Error(result.stderr.trim() || "p4 revert failed");
  }
}

export async function moveFiles(
  p4: P4Runner,
  client: string,
  files: string[],
  changelist: string,
): Promise<void> {
  const result = await p4.run(["reopen", "-c", changelist, ...files], { client });
  if (result.code !== 0) {
    throw new Error(result.stderr.trim() || "p4 reopen failed");
  }
}
