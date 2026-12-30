import * as vscode from "vscode";
import type { ClientMapping, ProviderAssignment } from "../discovery/assignProviders";
import { clientMapChildren, clientMapRoots, type ClientMapNode } from "./treeModel";

export class ClientMapTreeProvider implements vscode.TreeDataProvider<ClientMapNode> {
  private readonly emitter = new vscode.EventEmitter<ClientMapNode | undefined | void>();
  readonly onDidChangeTreeData = this.emitter.event;
  private clients: ClientMapping[] = [];
  private assignments: ProviderAssignment[] = [];

  replace(clients: ClientMapping[], assignments: ProviderAssignment[]): void {
    this.clients = clients;
    this.assignments = assignments;
    this.emitter.fire();
  }

  getTreeItem(element: ClientMapNode): vscode.TreeItem {
    if (element.kind === "client") {
      const item = new vscode.TreeItem(
        element.readOnly ? `${element.clientName} (read-only)` : element.clientName,
        vscode.TreeItemCollapsibleState.Expanded,
      );
      item.contextValue = element.readOnly ? "perforce.clientMap.clientReadOnly" : "perforce.clientMap.client";
      item.tooltip = element.stream
        ? `Stream ${element.stream}`
        : element.roots.join(", ");
      return item;
    }
    const item = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.None);
    item.contextValue = element.readOnly
      ? "perforce.clientMap.viewReadOnly"
      : "perforce.clientMap.view";
    item.description = element.line.kind;
    item.tooltip = element.line.unresolved
      ? `${element.line.raw} (unresolved)`
      : element.line.raw;
    return item;
  }

  getChildren(element?: ClientMapNode): ClientMapNode[] {
    if (!element) {
      return clientMapRoots(this.clients, this.assignments);
    }
    if (element.kind !== "client") {
      return [];
    }
    const client = this.clients.find((item) => item.name === element.clientName);
    return client ? clientMapChildren(client) : [];
  }
}
