export type StatusDecoration = {
  letter: string;
  tooltip: string;
  color: string;
  strikeThrough: boolean;
  propagate: boolean;
};

export function statusDecoration(action: string): StatusDecoration | undefined {
  const unresolved = action.endsWith("-unresolved");
  const base = unresolved ? action.replace(/-unresolved$/, "") : action;

  if (unresolved) {
    return {
      letter: "!",
      tooltip: `${labelForAction(base)} unresolved`,
      color: "gitDecoration.conflictingResourceForeground",
      strikeThrough: base === "delete" || base === "move/delete",
      propagate: false,
    };
  }

  switch (base) {
    case "delete":
    case "move/delete":
    case "archive":
    case "purge":
      return {
        letter: "D",
        tooltip: "Deleted",
        color: "gitDecoration.deletedResourceForeground",
        strikeThrough: true,
        propagate: false,
      };
    case "add":
    case "branch":
    case "import":
      return {
        letter: "A",
        tooltip: "Added",
        color: "gitDecoration.addedResourceForeground",
        strikeThrough: false,
        propagate: true,
      };
    case "edit":
    case "integrate":
      return {
        letter: "M",
        tooltip: "Modified",
        color: "gitDecoration.modifiedResourceForeground",
        strikeThrough: false,
        propagate: true,
      };
    case "dirty":
      return {
        letter: "M",
        tooltip: "Modified, not opened",
        color: "gitDecoration.modifiedResourceForeground",
        strikeThrough: false,
        propagate: true,
      };
    case "move/add":
      return {
        letter: "R",
        tooltip: "Moved",
        color: "gitDecoration.renamedResourceForeground",
        strikeThrough: false,
        propagate: true,
      };
    case "untracked":
      return {
        letter: "U",
        tooltip: "Untracked",
        color: "gitDecoration.untrackedResourceForeground",
        strikeThrough: false,
        propagate: true,
      };
    case "shelved":
      return {
        letter: "M",
        tooltip: "Shelved",
        color: "gitDecoration.modifiedResourceForeground",
        strikeThrough: false,
        propagate: true,
      };
    default:
      return undefined;
  }
}

export function decorationEntriesFromChangelists(
  changelists: { id: string; files: { path: string; action: string }[] }[],
): { path: string; action: string }[] {
  const byPath = new Map<string, string>();
  for (const changelist of changelists) {
    const shelved = changelist.id.endsWith("-shelved");
    for (const file of changelist.files) {
      if (shelved && byPath.has(file.path)) {
        continue;
      }
      byPath.set(file.path, file.action);
    }
  }
  return [...byPath.entries()].map(([path, action]) => ({ path, action }));
}

function labelForAction(action: string): string {
  switch (action) {
    case "delete":
    case "move/delete":
      return "Deleted";
    case "add":
    case "branch":
      return "Added";
    case "move/add":
      return "Moved";
    default:
      return "Modified";
  }
}
