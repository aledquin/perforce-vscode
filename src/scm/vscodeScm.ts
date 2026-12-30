import * as vscode from "vscode";
import { realFsPath } from "../discovery/realPath";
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

  matchesCommandArg(arg: unknown): boolean {
    return arg === this.group;
  }

  dispose(): void {
    this.group.dispose();
  }
}

const defaultSubmitPlaceholder = "Description (Ctrl+Enter to submit on default)";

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

  constructor(sourceControl: vscode.SourceControl) {
    this.sourceControl = sourceControl;
    this.sourceControl.inputBox.placeholder = defaultSubmitPlaceholder;
    this.sourceControl.acceptInputCommand = {
      command: "perforce.submitDefault",
      title: "Submit",
      arguments: [this.sourceControl],
    };
    this.sourceControl.quickDiffProvider = {
      provideOriginalResource: (uri) => {
        if (uri.scheme !== "file") {
          return undefined;
        }
        const resolved = realFsPath(uri.fsPath);
        return vscode.Uri.from({ scheme: "p4-have", path: resolved, query: resolved });
      },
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

  showSubmitError(message: string): void {
    this.sourceControl.inputBox.placeholder = message;
  }

  clearSubmitError(): void {
    this.sourceControl.inputBox.placeholder = defaultSubmitPlaceholder;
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
  return handle instanceof VscodeSourceControl ? handle.sourceControl.inputBox.value : "";
}

export function clearSourceControlInput(handle: SourceControlHandle): void {
  if (handle instanceof VscodeSourceControl) {
    handle.sourceControl.inputBox.value = "";
  }
}
