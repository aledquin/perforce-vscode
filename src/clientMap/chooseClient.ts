import {
  providerClaimsPath,
  type ProviderAssignment,
} from "../discovery/assignProviders";

export type ClientChoice =
  | { kind: "one"; clientName: string }
  | { kind: "ask"; clientNames: string[] }
  | { kind: "none" };

export function clientChoiceForAdd(
  assignments: ProviderAssignment[],
  localPath?: string,
): ClientChoice {
  const names = assignments.map((assignment) => assignment.clientName).sort();
  if (names.length === 0) {
    return { kind: "none" };
  }
  if (names.length === 1) {
    return { kind: "one", clientName: names[0] };
  }
  if (localPath) {
    const claiming = assignments
      .filter((assignment) => providerClaimsPath(assignment, localPath))
      .map((assignment) => assignment.clientName)
      .sort();
    if (claiming.length === 1) {
      return { kind: "one", clientName: claiming[0] };
    }
  }
  return { kind: "ask", clientNames: names };
}
