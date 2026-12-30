import {
  assignProviders,
  providerClaimsPath,
  type ClientMapping,
} from "../discovery/assignProviders";
import { isEqualOrInside, normalizeFsPath } from "../discovery/paths";
import { parseViewLine, parseViewLines, type ParsedViewLine } from "./viewLines";

export type ViewEditResult =
  | { ok: true; view: string[]; noop?: boolean; message?: string }
  | { ok: false; reason: string };

export function directoryIncludeLine(
  depotPath: string,
  clientName: string,
  clientRelativePath: string,
): string {
  const depot = withDirectoryWildcard(depotPath);
  const clientSide = clientRelativePath
    ? `//${clientName}/${trimSlashes(clientRelativePath)}/...`
    : `//${clientName}/...`;
  return `${depot} ${clientSide}`;
}

export function fileIncludeLine(
  depotPath: string,
  clientName: string,
  clientRelativePath: string,
): string {
  return `${stripDirectoryWildcard(depotPath)} //${clientName}/${trimSlashes(clientRelativePath)}`;
}

export function clientRelativePath(
  client: ClientMapping,
  localPath: string,
): { root: string; relative: string } | undefined {
  const normalized = normalizeFsPath(localPath);
  const roots = [...client.roots].sort((left, right) => right.length - left.length);
  for (const root of roots) {
    if (isEqualOrInside(normalized, root)) {
      const relative =
        normalized === normalizeFsPath(root)
          ? ""
          : normalized.slice(normalizeFsPath(root).length + 1);
      return { root, relative };
    }
  }
  return undefined;
}

export function addDirectoryMapping(
  client: ClientMapping,
  localPath: string,
  depotPath: string,
): ViewEditResult {
  return addMapping(client, localPath, depotPath, true);
}

export function addFileMapping(
  client: ClientMapping,
  localPath: string,
  depotPath: string,
): ViewEditResult {
  return addMapping(client, localPath, depotPath, false);
}

export function removeMapping(
  client: ClientMapping,
  localPath: string,
  options?: { excludeDepotPath?: string; rawLine?: string },
): ViewEditResult {
  if (client.stream) {
    return { ok: false, reason: `Client ${client.name} is a stream client and is read-only.` };
  }
  const parsed = parseViewLines(client);
  const normalized = normalizeFsPath(localPath);
  const selected = options?.rawLine
    ? parsed.find((line) => line.raw === options.rawLine)
    : parsed.find((line) => line.localPath === normalized);
  if (selected && !selected.editable) {
    return {
      ok: false,
      reason: "Quoted paths and extra wildcards stay visible and cannot be edited in this ship.",
    };
  }

  const exactExclude = parsed.find(
    (line) => line.kind === "exclude" && line.localPath === normalized,
  );
  if (exactExclude) {
    return {
      ok: true,
      view: (client.view ?? []).filter((line) => line.trim() !== exactExclude.raw),
    };
  }

  const exactInclude = parsed.find(
    (line) =>
      (line.kind === "include" || line.kind === "overlay") && line.localPath === normalized,
  );
  if (exactInclude) {
    const remainingIncludes = parsed.filter(
      (line) =>
        (line.kind === "include" || line.kind === "overlay") && line.raw !== exactInclude.raw,
    );
    if (remainingIncludes.length === 0) {
      return { ok: false, reason: "The last remaining include line cannot be removed." };
    }
    return {
      ok: true,
      view: (client.view ?? []).filter((line) => line.trim() !== exactInclude.raw),
    };
  }

  const covering = coveringInclude(client, normalized);
  if (!covering) {
    return { ok: false, reason: `No View line currently maps ${normalized}.` };
  }
  const relative = clientRelativePath(client, normalized);
  if (!relative) {
    return { ok: false, reason: `${normalized} is outside client ${client.name}.` };
  }
  const depot =
    options?.excludeDepotPath ?? deriveDepotFromParent(covering, normalized);
  if (!depot) {
    return { ok: false, reason: "Could not derive a depot path for the exclude line." };
  }
  const exclude = covering.directory
    ? `-${directoryIncludeLine(depot, client.name, relative.relative)}`
    : `-${fileIncludeLine(depot, client.name, relative.relative)}`;
  return { ok: true, view: [...(client.view ?? []), exclude] };
}

export function coveringInclude(
  client: ClientMapping,
  localPath: string,
): ParsedViewLine | undefined {
  const normalized = normalizeFsPath(localPath);
  const includes = parseViewLines(client).filter(
    (line) =>
      (line.kind === "include" || line.kind === "overlay") &&
      line.localPath &&
      isEqualOrInside(normalized, line.localPath),
  );
  return includes.sort(
    (left, right) => (right.localPath?.length ?? 0) - (left.localPath?.length ?? 0),
  )[0];
}

export function deriveDepotFromParent(
  parent: { depotPath: string; localPath?: string },
  localPath: string,
): string | undefined {
  if (!parent.localPath) {
    return undefined;
  }
  const normalized = normalizeFsPath(localPath);
  const parentLocal = normalizeFsPath(parent.localPath);
  if (!isEqualOrInside(normalized, parentLocal)) {
    return undefined;
  }
  const suffix = normalized === parentLocal ? "" : normalized.slice(parentLocal.length + 1);
  const depotBase = stripDirectoryWildcard(parent.depotPath);
  return suffix ? `${depotBase}/${suffix}` : depotBase;
}

export function pathIsMapped(client: ClientMapping, localPath: string): boolean {
  const assignment = assignProviders([localPath], [client]);
  if (!assignment.ok || assignment.assignments.length === 0) {
    return false;
  }
  return providerClaimsPath(assignment.assignments[0], localPath);
}

function addMapping(
  client: ClientMapping,
  localPath: string,
  depotPath: string,
  directory: boolean,
): ViewEditResult {
  if (client.stream) {
    return { ok: false, reason: `Client ${client.name} is a stream client and is read-only.` };
  }
  const relative = clientRelativePath(client, localPath);
  if (!relative) {
    return { ok: false, reason: `${localPath} is outside client ${client.name}.` };
  }
  if (pathIsMapped(client, localPath)) {
    return {
      ok: true,
      view: client.view ?? [],
      noop: true,
      message: `${localPath} is already included.`,
    };
  }
  const line = directory
    ? directoryIncludeLine(depotPath, client.name, relative.relative)
    : fileIncludeLine(depotPath, client.name, relative.relative);
  const parsed = parseViewLine(line, client);
  if (!parsed.editable) {
    return {
      ok: false,
      reason: "Quoted paths and extra wildcards cannot be added in this ship.",
    };
  }
  return { ok: true, view: [...(client.view ?? []), line] };
}

function withDirectoryWildcard(path: string): string {
  const stripped = stripDirectoryWildcard(path).replace(/\/$/, "");
  return `${stripped}/...`;
}

function stripDirectoryWildcard(path: string): string {
  return path.endsWith("/...") ? path.slice(0, -4) : path;
}

function trimSlashes(path: string): string {
  return path.replace(/^\/+|\/+$/g, "");
}
