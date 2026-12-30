import * as vscode from "vscode";
import { realFsPath } from "../discovery/realPath";
import { statusDecoration } from "./statusDecoration";

export class PerforceFileDecorations implements vscode.FileDecorationProvider {
  private readonly actions = new Map<string, string>();
  private readonly emitter = new vscode.EventEmitter<undefined | vscode.Uri | vscode.Uri[]>();
  readonly onDidChangeFileDecorations = this.emitter.event;

  replace(entries: { path: string; action: string }[]): void {
    const previous = [...this.actions.keys()];
    this.actions.clear();
    for (const entry of entries) {
      this.actions.set(entry.path, entry.action);
    }
    const changed = [...new Set([...previous, ...this.actions.keys()])].map((file) =>
      vscode.Uri.file(file),
    );
    this.emitter.fire(changed.length > 0 ? changed : undefined);
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme !== "file") {
      return undefined;
    }
    const action = this.actions.get(uri.fsPath) ?? this.actions.get(realFsPath(uri.fsPath));
    if (!action) {
      return undefined;
    }
    const decoration = statusDecoration(action);
    if (!decoration) {
      return undefined;
    }
    const fileDecoration = new vscode.FileDecoration(
      decoration.letter,
      decoration.tooltip,
      new vscode.ThemeColor(decoration.color),
    );
    fileDecoration.propagate = decoration.propagate;
    return fileDecoration;
  }
}
