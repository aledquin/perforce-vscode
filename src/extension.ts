import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { discoverClients } from "./discovery/discoverClients";
import { CliP4Client } from "./p4/CliP4Client";
import { parseClientForm, parseClientsZtag, type ClientSpec } from "./p4/parseClients";
import { parseInfoZtag } from "./p4/parseInfo";
import { redactSecrets } from "./p4/redactSecrets";
import { resolveP4Port } from "./p4/resolveP4Port";
import { assignProviders } from "./scm/assignProviders";
import { registerProviders } from "./scm/providerRegistry";

let output: vscode.OutputChannel | undefined;
const providers: vscode.Disposable[] = [];

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel("Perforce");
  context.subscriptions.push(output);
  context.subscriptions.push(
    vscode.commands.registerCommand("perforce.refresh", () => refresh(context)),
  );
  await refresh(context);
}

export function deactivate(): void {
  disposeProviders();
}

async function refresh(context: vscode.ExtensionContext): Promise<void> {
  disposeProviders();

  const explorerPaths = realExplorerPaths();
  if (explorerPaths.length === 0) {
    log("No Explorer folders are open.");
    return;
  }

  const p4 = new CliP4Client({
    log: (line) => log(line),
  });

  try {
    const p4port = await resolveP4Port({
      env: process.env,
      readP4Set: async () => {
        const setResult = await p4.run("set", [], { cwd: explorerPaths[0] });
        return setResult.stdout;
      },
      readP4Config: async () => readP4Config(explorerPaths[0]),
    });
    if (!p4port) {
      log("P4PORT is not set. Resolve the server address before login.");
      void vscode.window.showErrorMessage(
        "Perforce P4PORT is not set. Set the server address before login.",
      );
      return;
    }
    log(`Using P4PORT ${p4port}`);

    const login = await p4.run("login", ["-s"], { cwd: explorerPaths[0] });
    if (login.exitCode !== 0) {
      log("Ticket missing or expired. Run Perforce login after P4PORT is set.");
      void vscode.window.showErrorMessage(
        "Perforce ticket is missing or expired. Log in after P4PORT is resolved.",
      );
      return;
    }

    const infoResult = await p4.run("info", [], { cwd: explorerPaths[0], ztag: true });
    const info = parseInfoZtag(infoResult.stdout);
    if (!info?.userName) {
      log("Unable to read the Perforce user from p4 info.");
      return;
    }

    const clientsResult = await p4.run("clients", ["-u", info.userName], {
      cwd: explorerPaths[0],
      ztag: true,
    });
    const listed = parseClientsZtag(clientsResult.stdout);
    const clients = await fillClientViews(p4, listed, explorerPaths[0]);
    const matches = discoverClients({
      explorerPaths,
      hostname: os.hostname(),
      clients,
    });

    if (matches.length === 0) {
      log("No matching Perforce client for the open Explorer folders.");
      void vscode.window.showWarningMessage(
        "No Perforce client matches the open Explorer folders.",
      );
      return;
    }

    const registry = registerProviders(assignProviders(matches));
    for (const refused of registry.refused) {
      log(refused.reason);
    }
    if (registry.refused.length > 0) {
      void vscode.window.showErrorMessage(
        "Overlapping Perforce client mappings are unsupported in version one.",
      );
    }

    for (const assignment of registry.accepted) {
      const sourceControl = vscode.scm.createSourceControl(
        "perforce",
        assignment.label,
        vscode.Uri.file(assignment.rootPath),
      );
      sourceControl.createResourceGroup("default", "Default");
      providers.push(sourceControl);
      context.subscriptions.push(sourceControl);
      log(`Registered ${assignment.label} for ${assignment.mappedFolders.join(", ")}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/ENOENT/.test(message)) {
      log("p4 is missing from PATH.");
      void vscode.window.showErrorMessage("The p4 command was not found on this Linux host.");
      return;
    }
    log(redactSecrets(message));
  }
}

async function fillClientViews(
  p4: CliP4Client,
  clients: ClientSpec[],
  cwd: string,
): Promise<ClientSpec[]> {
  const filled: ClientSpec[] = [];
  for (const client of clients) {
    if (client.view.length > 0) {
      filled.push(client);
      continue;
    }
    const spec = await p4.run("client", ["-o", client.client], { cwd });
    const parsed = parseClientForm(spec.stdout);
    filled.push(parsed ? { ...client, ...parsed, view: parsed.view } : client);
  }
  return filled;
}

function realExplorerPaths(): string[] {
  const folders = vscode.workspace.workspaceFolders ?? [];
  const paths: string[] = [];
  for (const folder of folders) {
    try {
      paths.push(fs.realpathSync(folder.uri.fsPath));
    } catch {
      paths.push(folder.uri.fsPath);
    }
  }
  return paths;
}

function disposeProviders(): void {
  while (providers.length > 0) {
    providers.pop()?.dispose();
  }
}

function readP4Config(startDir: string): string | undefined {
  const configName = process.env.P4CONFIG;
  if (!configName) {
    return undefined;
  }
  let current = startDir;
  while (true) {
    const candidate = path.join(current, configName);
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, "utf8");
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

function log(line: string): void {
  output?.appendLine(redactSecrets(line));
}
