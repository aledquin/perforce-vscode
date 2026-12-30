import * as fs from "node:fs";
import type { P4Runner } from "../p4/p4Cli";
import { fileCommand } from "../p4/p4Args";
import { parseZtagRecords } from "../p4/parseClients";

export type FileState = "untracked" | "depot" | "opened" | "unresolved" | "unknown";

export async function readFileState(
  p4: P4Runner,
  client: string,
  filePath: string,
): Promise<FileState> {
  const states = await readFileStates(p4, client, [filePath]);
  return states.get(filePath) ?? "unknown";
}

export async function readFileStates(
  p4: P4Runner,
  client: string,
  files: string[],
): Promise<Map<string, FileState>> {
  const states = new Map<string, FileState>();
  if (files.length === 0) {
    return states;
  }
  const invocation = fileCommand(["-ztag", "fstat"], files);
  const result = await p4.run(invocation.args, { client, stdin: invocation.stdin });
  const records = parseZtagRecords(result.stdout);
  const message = `${result.stderr}\n${result.stdout}`;
  for (const file of files) {
    states.set(file, classifyFile(file, matchRecord(records, file, files.length), message, files.length));
  }
  return states;
}

function classifyFile(
  filePath: string,
  record: Record<string, string[]> | undefined,
  message: string,
  requestedCount: number,
): FileState {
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
  if (isMissingDepotFile(message, filePath, requestedCount) && localFileExists(filePath)) {
    return "untracked";
  }
  return "unknown";
}

function matchRecord(
  records: Record<string, string[]>[],
  filePath: string,
  requestedCount: number,
): Record<string, string[]> | undefined {
  const matched = records.find((record) => recordMatches(record, filePath));
  if (matched) {
    return matched;
  }
  if (requestedCount === 1 && records.length === 1) {
    return records[0];
  }
  return undefined;
}

function recordMatches(record: Record<string, string[]>, filePath: string): boolean {
  return [record.path?.[0], record.clientFile?.[0], record.depotFile?.[0]].includes(filePath);
}

function isMissingDepotFile(message: string, filePath: string, requestedCount: number): boolean {
  if (!/no such file/i.test(message)) {
    return false;
  }
  return message.includes(filePath) || requestedCount === 1;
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
  const command = changelist === "default" ? [action] : [action, "-c", changelist];
  await runFileCommand(p4, client, command, files, `p4 ${action} failed`);
}

export async function revertFiles(
  p4: P4Runner,
  client: string,
  files: string[],
): Promise<void> {
  await runFileCommand(p4, client, ["revert"], files, "p4 revert failed");
}

export async function moveFiles(
  p4: P4Runner,
  client: string,
  files: string[],
  changelist: string,
): Promise<void> {
  await runFileCommand(p4, client, ["reopen", "-c", changelist], files, "p4 reopen failed");
}

async function runFileCommand(
  p4: P4Runner,
  client: string,
  command: string[],
  files: string[],
  fallback: string,
): Promise<void> {
  const invocation = fileCommand(command, files);
  const result = await p4.run(invocation.args, { client, stdin: invocation.stdin });
  if (result.code !== 0) {
    throw new Error(result.stderr.trim() || result.stdout.trim() || fallback);
  }
}
