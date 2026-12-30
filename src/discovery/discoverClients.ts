import { intersectFolders, isInsideOrEqual, normalizeFsPath } from "../paths";
import type { ClientSpec } from "../p4/parseClients";

export interface ClientMatch {
  client: string;
  explorerPath: string;
  mappedFolder: string;
  clientRoot: string;
}

export interface DiscoverClientsInput {
  explorerPaths: string[];
  hostname: string;
  clients: ClientSpec[];
}

export function discoverClients(input: DiscoverClientsInput): ClientMatch[] {
  const matches: ClientMatch[] = [];
  const explorerPaths = input.explorerPaths.map(normalizeFsPath);

  for (const explorerPath of explorerPaths) {
    for (const client of input.clients) {
      if (!hostMatches(client.host, input.hostname)) {
        continue;
      }
      const mapping = matchClientToExplorer(client, explorerPath);
      if (mapping) {
        matches.push(mapping);
      }
    }
  }

  return matches;
}

function hostMatches(clientHost: string, hostname: string): boolean {
  if (!clientHost.trim()) {
    return true;
  }
  return clientHost.trim().toLowerCase() === hostname.trim().toLowerCase();
}

function matchClientToExplorer(client: ClientSpec, explorerPath: string): ClientMatch | undefined {
  const roots = [client.root, ...client.altRoots].map(normalizeFsPath).filter(Boolean);
  let best: ClientMatch | undefined;

  for (const root of roots) {
    const overlap = intersectFolders(explorerPath, root);
    if (!overlap) {
      continue;
    }
    const mappedFolder = applyView(client, root, overlap);
    if (!mappedFolder) {
      continue;
    }
    const candidate: ClientMatch = {
      client: client.client,
      explorerPath,
      mappedFolder,
      clientRoot: root,
    };
    if (!best || mappedFolder.length > best.mappedFolder.length) {
      best = candidate;
    }
  }

  return best;
}

function applyView(client: ClientSpec, clientRoot: string, overlap: string): string | undefined {
  const includes = viewLocalPaths(client, clientRoot, false);
  const excludes = viewLocalPaths(client, clientRoot, true);

  const includeRoots = includes.length > 0 ? includes : [clientRoot];
  let mapped: string | undefined;
  for (const include of includeRoots) {
    const hit = intersectFolders(overlap, include);
    if (hit && (!mapped || hit.length > mapped.length)) {
      mapped = hit;
    }
  }
  if (!mapped) {
    return undefined;
  }
  if (excludes.some((exclude) => isInsideOrEqual(mapped!, exclude))) {
    return undefined;
  }
  return mapped;
}

function viewLocalPaths(client: ClientSpec, clientRoot: string, exclusions: boolean): string[] {
  const paths: string[] = [];
  for (const line of client.view) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const excluded = trimmed.startsWith("-");
    if (excluded !== exclusions) {
      continue;
    }
    const body = trimmed.replace(/^[-+]/, "").trim();
    const parts = body.split(/\s+/);
    const clientSide = parts[1];
    if (!clientSide) {
      continue;
    }
    const local = clientPathToLocal(client.client, clientRoot, clientSide);
    if (local) {
      paths.push(local);
    }
  }
  return paths;
}

function clientPathToLocal(clientName: string, clientRoot: string, clientSide: string): string | undefined {
  const prefix = `//${clientName}`;
  if (clientSide === `${prefix}/...` || clientSide === prefix) {
    return clientRoot;
  }
  if (!clientSide.startsWith(`${prefix}/`)) {
    return undefined;
  }
  let relative = clientSide.slice(prefix.length + 1);
  if (relative.endsWith("/...")) {
    relative = relative.slice(0, -4);
  } else if (relative.endsWith("...")) {
    relative = relative.slice(0, -3).replace(/\/$/, "");
  }
  return relative ? normalizeFsPath(`${clientRoot}/${relative}`) : clientRoot;
}
