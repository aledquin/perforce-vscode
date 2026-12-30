import * as vscode from "vscode";
import { assignProviders } from "./discovery/assignProviders";
import { discoverClients } from "./discovery/discoverClients";
import { P4Cli, redactP4Text } from "./p4/p4Cli";
import { ProviderRegistry } from "./scm/providerRegistry";
import { createVscodeScmApi } from "./scm/vscodeScm";

export async function activate(
  context: vscode.ExtensionContext,
): Promise<void> {
  const output = vscode.window.createOutputChannel("Perforce");
  const registry = new ProviderRegistry(createVscodeScmApi());
  const p4 = new P4Cli();

  const refresh = async (): Promise<void> => {
    const folders =
      vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath) ??
      [];
    if (folders.length === 0) {
      registry.sync({ ok: true, assignments: [] });
      output.appendLine("No Explorer folders are open.");
      return;
    }

    const discovery = await discoverClients(p4);
    if (!discovery.ok) {
      registry.sync({ ok: true, assignments: [] });
      output.appendLine(redactP4Text(discovery.message));
      void vscode.window.showWarningMessage(discovery.message);
      return;
    }

    const assignment = assignProviders(folders, discovery.clients);
    const status = registry.sync(assignment);
    if (status.kind === "overlap") {
      const message = `Overlapping Perforce client mappings on ${status.path} (${status.clients.join(", ")}) are unsupported.`;
      output.appendLine(message);
      void vscode.window.showErrorMessage(message);
      return;
    }
    if (status.kind === "empty") {
      output.appendLine(
        "No Perforce client mapping matched the open Explorer folders.",
      );
      return;
    }

    output.appendLine(
      `Registered ${status.providers.length} Perforce Source Control provider(s).`,
    );
  };

  context.subscriptions.push(
    output,
    { dispose: () => registry.dispose() },
    vscode.commands.registerCommand("perforce.refresh", () => refresh()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void refresh();
    }),
  );

  await refresh();
}

export function deactivate(): void {
  // Providers are disposed through extension subscriptions.
}
