import { numberedFields, parseZtagRecords } from "./parseZtag";

export interface ClientSpec {
  client: string;
  owner: string;
  host: string;
  root: string;
  altRoots: string[];
  view: string[];
  description: string;
}

export function parseClientsZtag(output: string): ClientSpec[] {
  return parseZtagRecords(output)
    .map(recordToClient)
    .filter((client): client is ClientSpec => client !== undefined);
}

export function parseClientForm(output: string): ClientSpec | undefined {
  const fields = new Map<string, string[]>();
  let current: string | undefined;

  for (const rawLine of output.split(/\r?\n/)) {
    const fieldMatch = rawLine.match(/^([A-Za-z][A-Za-z0-9]*):\s*(.*)$/);
    if (fieldMatch) {
      current = fieldMatch[1];
      const value = fieldMatch[2];
      fields.set(current, value ? [value] : []);
      continue;
    }
    if (current && /^\s+\S/.test(rawLine)) {
      const list = fields.get(current) ?? [];
      list.push(rawLine.trim());
      fields.set(current, list);
    }
  }

  const client = fields.get("Client")?.[0];
  const root = fields.get("Root")?.[0];
  if (!client || !root) {
    return undefined;
  }

  return {
    client,
    owner: fields.get("Owner")?.[0] ?? "",
    host: fields.get("Host")?.[0] ?? "",
    root,
    altRoots: fields.get("AltRoots") ?? [],
    view: fields.get("View") ?? [],
    description: (fields.get("Description") ?? []).join("\n"),
  };
}

function recordToClient(record: Record<string, string>): ClientSpec | undefined {
  const client = record.client ?? record.Client;
  const root = record.Root;
  if (!client || !root) {
    return undefined;
  }
  return {
    client,
    owner: record.Owner ?? "",
    host: record.Host ?? "",
    root,
    altRoots: numberedFields(record, "AltRoots"),
    view: numberedFields(record, "View"),
    description: record.Description ?? "",
  };
}
