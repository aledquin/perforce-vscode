import { pathsOverlap } from "../paths";
import type { ProviderAssignment } from "./assignProviders";

export interface RefusedProvider {
  provider: ProviderAssignment;
  reason: string;
}

export interface RegistryResult {
  accepted: ProviderAssignment[];
  refused: RefusedProvider[];
}

export function registerProviders(providers: ProviderAssignment[]): RegistryResult {
  const overlapping = new Set<string>();

  for (let i = 0; i < providers.length; i += 1) {
    for (let j = i + 1; j < providers.length; j += 1) {
      if (providersOverlap(providers[i], providers[j])) {
        overlapping.add(providers[i].client);
        overlapping.add(providers[j].client);
      }
    }
  }

  const accepted: ProviderAssignment[] = [];
  const refused: RefusedProvider[] = [];
  for (const provider of providers) {
    if (overlapping.has(provider.client)) {
      refused.push({
        provider,
        reason: `Overlapping client views on the same path are unsupported: ${provider.client} (${provider.mappedFolders.join(", ")})`,
      });
    } else {
      accepted.push(provider);
    }
  }
  return { accepted, refused };
}

function providersOverlap(left: ProviderAssignment, right: ProviderAssignment): boolean {
  for (const leftFolder of left.mappedFolders) {
    for (const rightFolder of right.mappedFolders) {
      if (pathsOverlap(leftFolder, rightFolder)) {
        return true;
      }
    }
  }
  return false;
}
