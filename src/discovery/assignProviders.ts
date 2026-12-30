/**
 * Map Explorer folders to Perforce clients and decide Source Control providers.
 * First milestone: one provider per client, sibling folders, refuse overlap.
 */

import {
  commonAncestor,
  isEqualOrInside,
  moreSpecificPath,
  normalizeFsPath,
  pathsOverlap,
  uniqueSorted,
} from "./paths";

export type ClientMapping = {
  name: string;
  /** Client Root plus any AltRoots, as absolute filesystem paths. */
  roots: string[];
  host?: string;
};

export type ProviderAssignment = {
  clientName: string;
  /** Folder paths this provider claims. Each path is owned only by this client. */
  mappedPaths: string[];
  /** Single rootUri for vscode.scm.createSourceControl. */
  rootUriPath: string;
};

export type AssignmentSuccess = {
  ok: true;
  assignments: ProviderAssignment[];
};

export type AssignmentOverlap = {
  ok: false;
  reason: "overlap";
  path: string;
  clients: string[];
};

export type AssignmentResult = AssignmentSuccess | AssignmentOverlap;

export function assignProviders(
  explorerFolders: string[],
  clients: ClientMapping[],
): AssignmentResult {
  const folders = uniqueSorted(explorerFolders);
  const candidates: ProviderAssignment[] = [];

  for (const client of clients) {
    const mappedPaths = collapseNestedPaths(
      claimedPathsForClient(folders, client.roots),
    );
    if (mappedPaths.length === 0) {
      continue;
    }
    candidates.push({
      clientName: client.name,
      mappedPaths,
      rootUriPath:
        mappedPaths.length === 1 ? mappedPaths[0] : commonAncestor(mappedPaths),
    });
  }

  const overlap = findOverlap(candidates);
  if (overlap) {
    return overlap;
  }

  candidates.sort((left, right) =>
    left.clientName.localeCompare(right.clientName),
  );
  return { ok: true, assignments: candidates };
}

export function providerClaimsPath(
  assignment: ProviderAssignment,
  filePath: string,
): boolean {
  const normalized = normalizeFsPath(filePath);
  return assignment.mappedPaths.some((mapped) =>
    isEqualOrInside(normalized, mapped),
  );
}

function claimedPathsForClient(
  explorerFolders: string[],
  roots: string[],
): string[] {
  const claimed: string[] = [];
  const normalizedRoots = uniqueSorted(roots.filter((root) => root.length > 0));

  for (const folder of explorerFolders) {
    for (const root of normalizedRoots) {
      if (isEqualOrInside(folder, root)) {
        claimed.push(folder);
      } else if (isEqualOrInside(root, folder)) {
        claimed.push(root);
      }
    }
  }

  return uniqueSorted(claimed);
}

function collapseNestedPaths(paths: string[]): string[] {
  const sorted = uniqueSorted(paths).sort(
    (left, right) => left.length - right.length,
  );
  const kept: string[] = [];
  for (const candidate of sorted) {
    if (kept.some((existing) => isEqualOrInside(candidate, existing))) {
      continue;
    }
    kept.push(candidate);
  }
  return kept.sort();
}

function findOverlap(
  assignments: ProviderAssignment[],
): AssignmentOverlap | undefined {
  for (let i = 0; i < assignments.length; i += 1) {
    for (let j = i + 1; j < assignments.length; j += 1) {
      const left = assignments[i];
      const right = assignments[j];
      for (const leftPath of left.mappedPaths) {
        for (const rightPath of right.mappedPaths) {
          if (!pathsOverlap(leftPath, rightPath)) {
            continue;
          }
          return {
            ok: false,
            reason: "overlap",
            path: moreSpecificPath(leftPath, rightPath),
            clients: [left.clientName, right.clientName].sort(),
          };
        }
      }
    }
  }
  return undefined;
}
