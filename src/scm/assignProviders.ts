import type { ClientMatch } from "../discovery/discoverClients";
import { isInsideOrEqual, longestCommonParent, normalizeFsPath } from "../paths";

export interface ProviderAssignment {
  client: string;
  label: string;
  rootPath: string;
  mappedFolders: string[];
}

export function assignProviders(matches: ClientMatch[]): ProviderAssignment[] {
  const byClient = new Map<string, string[]>();
  for (const match of matches) {
    const folders = byClient.get(match.client) ?? [];
    const mapped = normalizeFsPath(match.mappedFolder);
    if (!folders.includes(mapped)) {
      folders.push(mapped);
    }
    byClient.set(match.client, folders);
  }

  return [...byClient.entries()].map(([client, mappedFolders]) => ({
    client,
    label: `Perforce: ${client}`,
    rootPath: mappedFolders.length === 1 ? mappedFolders[0] : longestCommonParent(mappedFolders),
    mappedFolders,
  }));
}

export function providerCovers(provider: ProviderAssignment, filePath: string): boolean {
  return provider.mappedFolders.some((folder) => isInsideOrEqual(filePath, folder));
}
