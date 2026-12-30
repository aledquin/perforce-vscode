export type ResolveChoice = "yours" | "theirs" | "merge";

export function resolveArgs(choice: ResolveChoice, paths: string[]): string[] {
  const flag = choice === "yours" ? "-ay" : choice === "theirs" ? "-at" : "-am";
  return ["resolve", flag, ...paths];
}
