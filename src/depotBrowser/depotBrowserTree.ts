import * as vscode from "vscode";
import type { P4Runner } from "../p4/p4Cli";
import { loadDepotChildren, loadDepotRoots } from "./loadDepot";
import { describeDepotNode, type DepotNode } from "./treeModel";

export class DepotBrowserTreeProvider implements vscode.TreeDataProvider<DepotNode> {
  private readonly emitter = new vscode.EventEmitter<DepotNode | undefined | void>();
  readonly onDidChangeTreeData = this.emitter.event;
  private p4: P4Runner | undefined;
  private roots: DepotNode[] = [];
  private readonly children = new Map<string, DepotNode[]>();

  setRunner(p4: P4Runner | undefined): void {
    this.p4 = p4;
    this.roots = [];
    this.children.clear();
    this.emitter.fire();
  }

  refresh(): void {
    this.roots = [];
    this.children.clear();
    this.emitter.fire();
  }

  getTreeItem(element: DepotNode): vscode.TreeItem {
    const described = describeDepotNode(element);
    const item = new vscode.TreeItem(
      described.label,
      described.collapsible === "collapsed"
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.None,
    );
    item.contextValue = described.contextValue;
    item.tooltip = described.depotPath;
    return item;
  }

  async getChildren(element?: DepotNode): Promise<DepotNode[]> {
    if (!this.p4) {
      return [];
    }
    if (!element) {
      if (this.roots.length > 0) {
        return this.roots;
      }
      const loaded = await loadDepotRoots(this.p4);
      if (!loaded.ok) {
        void vscode.window.showWarningMessage(loaded.message);
      }
      this.roots = loaded.nodes;
      return loaded.nodes;
    }
    if (element.kind === "file") {
      return [];
    }
    const cached = this.children.get(element.depotPath);
    if (cached) {
      return cached;
    }
    const loaded = await loadDepotChildren(this.p4, element.depotPath);
    if (!loaded.ok) {
      void vscode.window.showWarningMessage(loaded.message);
      return [];
    }
    this.children.set(element.depotPath, loaded.nodes);
    return loaded.nodes;
  }
}
