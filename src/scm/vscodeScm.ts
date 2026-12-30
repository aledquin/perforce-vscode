import * as vscode from "vscode";
import type {
  ResourceGroupHandle,
  ScmApi,
  SourceControlHandle,
} from "./providerRegistry";

class VscodeResourceGroup implements ResourceGroupHandle {
  constructor(private readonly group: vscode.SourceControlResourceGroup) {}

  get id(): string {
    return this.group.id;
  }

  get label(): string {
    return this.group.label;
  }

  get resourceStates(): { path: string; action: string }[] {
    return this.group.resourceStates.map((state) => ({
      path: state.resourceUri.fsPath,
      action: state.contextValue ?? "",
    }));
  }

  set resourceStates(states: { path: string; action: string }[]) {
    this.group.resourceStates = states.map((state) => ({
      resourceUri: vscode.Uri.file(state.path),
      contextValue: state.action,
      decorations: {
        tooltip: state.action,
      },
    }));
  }

  dispose(): void {
    this.group.dispose();
  }
}

class VscodeSourceControl implements SourceControlHandle {
  readonly groups: ResourceGroupHandle[] = [];

  constructor(private readonly sourceControl: vscode.SourceControl) {}

  get id(): string {
    return this.sourceControl.id;
  }

  get label(): string {
    return this.sourceControl.label;
  }

  get rootUriPath(): string {
    return this.sourceControl.rootUri?.fsPath ?? "";
  }

  createResourceGroup(id: string, label: string): ResourceGroupHandle {
    const group = new VscodeResourceGroup(
      this.sourceControl.createResourceGroup(id, label),
    );
    this.groups.push(group);
    return group;
  }

  dispose(): void {
    this.sourceControl.dispose();
  }
}

export function createVscodeScmApi(): ScmApi {
  return {
    createSourceControl(
      id: string,
      label: string,
      rootUriPath: string,
    ): SourceControlHandle {
      const sourceControl = vscode.scm.createSourceControl(
        id,
        label,
        vscode.Uri.file(rootUriPath),
      );
      return new VscodeSourceControl(sourceControl);
    },
  };
}
