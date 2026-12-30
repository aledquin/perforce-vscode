import {
  assignProviders,
  type ClientMapping,
} from "../discovery/assignProviders";
import type { P4Runner } from "../p4/p4Cli";
import {
  isStreamClientSpec,
  replaceViewInFormSpec,
  viewLinesFromFormSpec,
} from "./clientSpec";

export type SaveClientViewResult =
  | { ok: true; refresh: true; spec: string }
  | { ok: false; refresh: false; reason: string };

export async function saveClientView(input: {
  p4: P4Runner;
  clientName: string;
  nextView: string[];
  explorerFolders: string[];
  clients: ClientMapping[];
}): Promise<SaveClientViewResult> {
  const specResult = await input.p4.run(["client", "-o", input.clientName], {
    client: input.clientName,
  });
  if (specResult.code !== 0) {
    return {
      ok: false,
      refresh: false,
      reason: specResult.stderr.trim() || specResult.stdout.trim() || "p4 client -o failed",
    };
  }
  if (isStreamClientSpec(specResult.stdout)) {
    return {
      ok: false,
      refresh: false,
      reason: `Client ${input.clientName} is a stream client and is read-only.`,
    };
  }

  const currentView = viewLinesFromFormSpec(specResult.stdout);
  if (sameView(currentView, input.nextView)) {
    return { ok: true, refresh: true, spec: specResult.stdout };
  }

  const edited = replaceViewInFormSpec(specResult.stdout, input.nextView);
  const proposedClients = input.clients.map((client) =>
    client.name === input.clientName ? { ...client, view: input.nextView } : client,
  );
  const assignment = assignProviders(input.explorerFolders, proposedClients);
  if (!assignment.ok) {
    return {
      ok: false,
      refresh: false,
      reason: `Overlapping Perforce client mappings on ${assignment.path} (${assignment.clients.join(", ")}) are unsupported.`,
    };
  }

  const saved = await input.p4.run(["client", "-i"], {
    client: input.clientName,
    stdin: edited,
  });
  if (saved.code !== 0) {
    return {
      ok: false,
      refresh: false,
      reason: saved.stderr.trim() || saved.stdout.trim() || "p4 client -i failed",
    };
  }
  return { ok: true, refresh: true, spec: edited };
}

function sameView(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((line, index) => line === right[index]);
}
