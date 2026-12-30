import type { ClientMapping, ProviderAssignment } from "../discovery/assignProviders";
import { parseViewLines, viewLineLabel, type ParsedViewLine } from "./viewLines";

export type ClientMapClientNode = {
  kind: "client";
  clientName: string;
  readOnly: boolean;
  stream?: string;
  roots: string[];
};

export type ClientMapViewNode = {
  kind: "view";
  clientName: string;
  index: number;
  line: ParsedViewLine;
  label: string;
  readOnly: boolean;
};

export type ClientMapNode = ClientMapClientNode | ClientMapViewNode;

export function clientMapRoots(
  clients: ClientMapping[],
  assignments: ProviderAssignment[],
): ClientMapClientNode[] {
  const active = new Set(assignments.map((assignment) => assignment.clientName));
  return clients
    .filter((client) => active.has(client.name))
    .slice()
    .sort((left, right) => left.name.localeCompare(right.name))
    .map((client) => ({
      kind: "client" as const,
      clientName: client.name,
      readOnly: Boolean(client.stream),
      ...(client.stream ? { stream: client.stream } : {}),
      roots: client.roots,
    }));
}

export function clientMapChildren(
  client: ClientMapping,
): ClientMapViewNode[] {
  const readOnly = Boolean(client.stream);
  return parseViewLines(client).map((line, index) => ({
    kind: "view" as const,
    clientName: client.name,
    index,
    line,
    label: viewLineLabel(line),
    readOnly: readOnly || !line.editable,
  }));
}
