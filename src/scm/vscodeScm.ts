import * as vscode from "vscode";
import type {
  ResourceGroupHandle,
  ScmApi,
  SourceControlHandle,
} from "./providerRegistry";
import { statusDecoration } from "./statusDecoration";

class VscodeResourceGroup implements ResourceGroupHandle {
  constructor(private readonly group: vscode.SourceControlResourceGroup) {}

  get id(): string {
    return this.group.id;
  }

  get label(): string {
    return this.group.label;
  }

  set label(value: string) {
    this.group.label = value;
  }

  get contextValue(): string | undefined {
    return this.group.contextValue;
  }

  set contextValue(value: string | undefined) {
    this.group.contextValue = value;
  }

  get hideWhenEmpty(): boolean | undefined {
    return this.group.hideWhenEmpty;
  }

  set hideWhenEmpty(value: boolean | undefined) {
    this.group.hideWhenEmpty = value;
  }

  get resourceStates(): { path: string; action: string }[] {
    return this.group.resourceStates.map((state) => ({
      path: state.resourceUri.fsPath,
      action: state.contextValue ?? "",
    }));
  }

  set resourceStates(states: { path: string; action: string }[]) {
    this.group.resourceStates = states.map((state) => {
      const unresolved = state.action.endsWith("-unresolved");
      const action = unresolved ? state.action.replace(/-unresolved$/, "") : state.action;
      return {
        resourceUri: vscode.Uri.file(state.path),
        contextValue: unresolved ? "unresolved" : action,
        command:
          action === "untracked"
            ? {
                command: "vscode.open",
                title: "Open",
                arguments: [vscode.Uri.file(state.path)],
              }
            : action === "shelved"
              ? {
                  command: "perforce.openShelvedDiff",
                  title: "Open Shelved Changes",
                  arguments: [vscode.Uri.file(state.path)],
                }
              : {
                  command: "perforce.openDiff",
                  title: "Open Changes",
                  arguments: [vscode.Uri.file(state.path)],
                },
        decorations: decorationsFor(state.action),
      };
    });
  }

  dispose(): void {
    this.group.dispose();
  }
}

function decorationsFor(action: string): vscode.SourceControlResourceDecorations {
  const decoration = statusDecoration(action);
  return {
    tooltip: decoration?.tooltip ?? action,
    strikeThrough: decoration?.strikeThrough ?? action === "delete",
  };
}

class VscodeSourceControl implements SourceControlHandle {
  readonly groups: ResourceGroupHandle[] = [];
  readonly sourceControl: vscode.SourceControl;
  changelistId = "";
  clientName = "";

  constructor(sourceControl: vscode.SourceControl) {
    this.sourceControl = sourceControl;
    this.sourceControl.quickDiffProvider = {
      provideOriginalResource: (uri) =>
        uri.scheme === "file"
          ? vscode.Uri.from({ scheme: "p4-have", path: uri.fsPath, query: uri.fsPath })
          : undefined,
    };
  }

  get id(): string {
    return this.sourceControl.id;
  }

  get label(): string {
    return this.sourceControl.label;
  }

  get rootUriPath(): string {
    return this.sourceControl.rootUri?.fsPath ?? "";
  }

  get inputVisible(): boolean {
    return this.sourceControl.inputBox.visible;
  }

  set inputVisible(value: boolean) {
    this.sourceControl.inputBox.visible = value;
  }

  get inputPlaceholder(): string {
    return this.sourceControl.inputBox.placeholder;
  }

  set inputPlaceholder(value: string) {
    this.sourceControl.inputBox.placeholder = value;
    this.sourceControl.acceptInputCommand = value
      ? {
          command: this.changelistId === "default" ? "perforce.submitDefault" : "perforce.saveDescription",
          title: this.changelistId === "default" ? "Submit" : "Save Description",
          arguments: [this.sourceControl],
        }
      : undefined;
  }

  get inputValue(): string {
    return this.sourceControl.inputBox.value;
  }

  set inputValue(value: string) {
    this.sourceControl.inputBox.value = value;
  }

  createResourceGroup(id: string, label: string): ResourceGroupHandle {
    const created = this.sourceControl.createResourceGroup(id, label);
    created.hideWhenEmpty = false;
    const group = new VscodeResourceGroup(created);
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

export function sourceControlInput(handle: SourceControlHandle): string {
  return handle.inputValue;
}

export function clearSourceControlInput(handle: SourceControlHandle): void {
  handle.inputValue = "";
}
