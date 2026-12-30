export type DepotNodeKind = "depot" | "directory" | "file";

export type DepotNode = {
  kind: DepotNodeKind;
  depotPath: string;
  label: string;
  collapsible: "collapsed" | "none";
  contextValue: string;
};

export function lastPathSegment(depotPath: string): string {
  const trimmed = depotPath.replace(/\/+$/, "");
  const parts = trimmed.split("/");
  return parts.at(-1) || trimmed;
}

export function depotRootNode(name: string): DepotNode {
  return {
    kind: "depot",
    depotPath: `//${name}`,
    label: name,
    collapsible: "collapsed",
    contextValue: "perforce.depotBrowser.depot",
  };
}

export function directoryNode(depotPath: string): DepotNode {
  return {
    kind: "directory",
    depotPath,
    label: lastPathSegment(depotPath),
    collapsible: "collapsed",
    contextValue: "perforce.depotBrowser.directory",
  };
}

export function fileNode(depotPath: string): DepotNode {
  return {
    kind: "file",
    depotPath,
    label: lastPathSegment(depotPath),
    collapsible: "none",
    contextValue: "perforce.depotBrowser.file",
  };
}

export function describeDepotNode(node: DepotNode): DepotNode {
  return { ...node };
}

export function childNodesFromListing(dirs: string[], files: string[]): DepotNode[] {
  return [...dirs.map(directoryNode), ...files.map(fileNode)];
}
