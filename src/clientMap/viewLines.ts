import {
  resolveViewLocalPath,
  type ClientMapping,
} from "../discovery/assignProviders";

export type ViewKind = "include" | "exclude" | "overlay";

export type ParsedViewLine = {
  raw: string;
  kind: ViewKind;
  depotPath: string;
  clientPath: string;
  quoted: boolean;
  extraWildcard: boolean;
  directory: boolean;
  localPath?: string;
  unresolved: boolean;
  editable: boolean;
};

export function parseViewLines(client: ClientMapping): ParsedViewLine[] {
  return (client.view ?? [])
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => parseViewLine(line, client));
}

export function parseViewLine(line: string, client: ClientMapping): ParsedViewLine {
  const trimmed = line.trim();
  const kind: ViewKind = trimmed.startsWith("-")
    ? "exclude"
    : trimmed.startsWith("+")
      ? "overlay"
      : "include";
  const body = trimmed.replace(/^[-+]/, "").trim();
  const quoted = body.includes('"');
  const tokens = quoted ? quotedTokens(body) : body.split(/\s+/).filter(Boolean);
  const depotPath = tokens[0] ?? "";
  const clientPath = tokens[1] ?? "";
  const extraWildcard = hasExtraWildcard(depotPath) || hasExtraWildcard(clientPath);
  const directory = depotPath.endsWith("/...") || clientPath.endsWith("/...");
  const localPath =
    !quoted && clientPath ? resolveViewLocalPath(client, clientPath) : undefined;
  const unresolved = quoted || !depotPath || !clientPath || !localPath;
  return {
    raw: trimmed,
    kind,
    depotPath,
    clientPath,
    quoted,
    extraWildcard,
    directory,
    ...(localPath ? { localPath } : {}),
    unresolved,
    editable: !quoted && !extraWildcard && Boolean(depotPath && clientPath),
  };
}

export function viewLineLabel(line: ParsedViewLine): string {
  const local = line.localPath ?? "unresolved";
  return `${line.depotPath}  ${line.clientPath}  ${local}`;
}

function quotedTokens(body: string): string[] {
  const tokens: string[] = [];
  const pattern = /"([^"]*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body))) {
    tokens.push(match[1] ?? match[2] ?? "");
  }
  return tokens;
}

function hasExtraWildcard(path: string): boolean {
  const withoutTrailing = path.endsWith("/...") ? path.slice(0, -4) : path;
  return /[*?]/.test(withoutTrailing) || withoutTrailing.includes("...") || /%%\d/.test(path);
}
