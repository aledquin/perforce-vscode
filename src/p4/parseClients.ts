import type { ClientMapping } from "../discovery/assignProviders";
import { normalizeFsPath } from "../discovery/paths";

type ZtagRecord = Record<string, string[]>;

export function parseZtagClients(stdout: string): ClientMapping[] {
  const records = parseZtagRecords(stdout);
  const clients: ClientMapping[] = [];

  for (const record of records) {
    const name = firstValue(record, "client");
    const root = firstValue(record, "Root") ?? firstValue(record, "root");
    if (!name || !root) {
      continue;
    }
    const altRoots = (record.AltRoots ?? record.altRoots ?? []).flatMap((value) =>
      value.split(/\s+/).filter((part) => part.length > 0),
    );
    const host = firstValue(record, "Host") ?? firstValue(record, "host") ?? "";
    const roots = [root, ...altRoots]
      .map(normalizeFsPath)
      .filter((value, index, all) => all.indexOf(value) === index);
    const view = [
      ...(record.View ?? []),
      ...numberedValues(record, "View"),
    ].filter((value, index, all) => value.length > 0 && all.indexOf(value) === index);
    const stream = (firstValue(record, "Stream") ?? firstValue(record, "stream") ?? "").trim();
    clients.push({
      name,
      roots,
      host,
      ...(view.length > 0 ? { view } : {}),
      ...(stream.length > 0 ? { stream } : {}),
    });
  }

  return clients;
}

export function parseZtagRecords(stdout: string): ZtagRecord[] {
  const records: ZtagRecord[] = [];
  let current: ZtagRecord | undefined;

  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (line.length === 0) {
      if (current) {
        records.push(current);
        current = undefined;
      }
      continue;
    }
    if (!line.startsWith("... ")) {
      if (current) {
        appendContinuation(current, rawLine);
      }
      continue;
    }
    const payload = line.slice(4);
    const separator = payload.indexOf(" ");
    const key = separator === -1 ? payload : payload.slice(0, separator);
    const value = separator === -1 ? "" : payload.slice(separator + 1);
    if (current && startsNewRecord(current, key)) {
      records.push(current);
      current = undefined;
    }
    if (!current) {
      current = {};
    }
    const existing = current[key] ?? [];
    existing.push(value);
    current[key] = existing;
  }

  if (current) {
    records.push(current);
  }
  return records;
}

function appendContinuation(record: ZtagRecord, rawLine: string): void {
  const keys = Object.keys(record);
  const lastKey = keys[keys.length - 1];
  if (!lastKey) {
    return;
  }
  const values = record[lastKey] ?? [];
  const addition = rawLine.replace(/^\t/, "").trimEnd();
  if (values.length === 0) {
    values.push(addition);
  } else {
    values[values.length - 1] = `${values[values.length - 1]}\n${addition}`;
  }
  record[lastKey] = values;
}

function startsNewRecord(current: ZtagRecord, key: string): boolean {
  if (key === "client" && current.client) {
    return true;
  }
  if (key === "change" && current.change) {
    return true;
  }
  if (key === "depotFile" && current.depotFile) {
    return true;
  }
  return key === "clientFile" && Boolean(current.clientFile) && !current.depotFile;
}

function firstValue(record: ZtagRecord, key: string): string | undefined {
  const values = record[key];
  if (!values || values.length === 0) {
    return undefined;
  }
  return values[0];
}

function numberedValues(record: ZtagRecord, prefix: string): string[] {
  const values: string[] = [];
  for (let index = 0; ; index += 1) {
    const entry = record[`${prefix}${index}`]?.[0];
    if (entry === undefined) {
      break;
    }
    values.push(entry);
  }
  return values;
}
