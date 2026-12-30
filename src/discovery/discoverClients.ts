import * as os from "node:os";
import type { ClientMapping } from "./assignProviders";
import { parseZtagClients, parseZtagRecords } from "../p4/parseClients";
import type { P4Runner } from "../p4/p4Cli";

export type DiscoveryFailure = {
  ok: false;
  reason: "p4-missing" | "p4-failed" | "no-clients";
  message: string;
};

export type DiscoverySuccess = {
  ok: true;
  clients: ClientMapping[];
};

export type DiscoveryResult = DiscoverySuccess | DiscoveryFailure;

export async function discoverClients(
  p4: P4Runner,
  hostname: string = os.hostname(),
  user: string | undefined = process.env.P4USER,
): Promise<DiscoveryResult> {
  const listArgs = user
    ? ["-ztag", "clients", "-u", user]
    : ["-ztag", "clients"];
  let listing;
  try {
    listing = await p4.run(listArgs);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("ENOENT")) {
      return {
        ok: false,
        reason: "p4-missing",
        message: "The p4 CLI was not found on this Linux host.",
      };
    }
    return { ok: false, reason: "p4-failed", message };
  }

  if (listing.code !== 0) {
    return {
      ok: false,
      reason: "p4-failed",
      message: listing.stderr.trim() || listing.stdout.trim() || "p4 clients failed",
    };
  }

  const listed = parseZtagClients(listing.stdout);
  const withAltRoots: ClientMapping[] = [];
  for (const client of listed) {
    withAltRoots.push(await enrichClient(p4, client));
  }

  const matchingHost = withAltRoots.filter((client) =>
    hostMatches(client.host, hostname),
  );

  if (matchingHost.length === 0) {
    return {
      ok: false,
      reason: "no-clients",
      message: "No Perforce client matched this host.",
    };
  }

  return { ok: true, clients: matchingHost };
}

async function enrichClient(
  p4: P4Runner,
  client: ClientMapping,
): Promise<ClientMapping> {
  try {
    const spec = await p4.run(["-ztag", "client", "-o", client.name]);
    if (spec.code !== 0) {
      return client;
    }
    const records = parseZtagRecords(spec.stdout);
    const record = records[0];
    if (!record) {
      return client;
    }
    const parsed = parseZtagClients(
      [
        `... client ${client.name}`,
        `... Root ${record.Root?.[0] ?? client.roots[0] ?? ""}`,
        `... Host ${record.Host?.[0] ?? client.host ?? ""}`,
        ...(record.AltRoots ?? []).map((value) => `... AltRoots ${value}`),
        ...(record.View ?? []).map((value) => `... View ${value}`),
        ...Object.keys(record)
          .filter((key) => /^View\d+$/.test(key))
          .sort()
          .map((key) => `... ${key} ${record[key][0]}`),
        ...(record.Stream?.[0] ? [`... Stream ${record.Stream[0]}`] : []),
      ].join("\n"),
    );
    return parsed[0] ?? client;
  } catch {
    return client;
  }
}

export function clientMappingFromTaggedSpec(
  clientName: string,
  stdout: string,
  fallbackRoot: string,
): ClientMapping {
  const record = parseZtagRecords(stdout)[0];
  const rebuilt = parseZtagClients(
    [
      `... client ${clientName}`,
      `... Root ${record?.Root?.[0] ?? record?.root?.[0] ?? fallbackRoot}`,
      `... Host ${record?.Host?.[0] ?? record?.host?.[0] ?? ""}`,
      ...(record?.AltRoots ?? []).map((value) => `... AltRoots ${value}`),
      ...(record?.View ?? []).map((value) => `... View ${value}`),
      ...Object.keys(record ?? {})
        .filter((key) => /^View\d+$/.test(key))
        .sort()
        .map((key) => `... ${key} ${record?.[key]?.[0] ?? ""}`),
      ...(record?.Stream?.[0] ? [`... Stream ${record.Stream[0]}`] : []),
    ].join("\n"),
  );
  return (
    rebuilt[0] ?? {
      name: clientName,
      roots: [fallbackRoot],
    }
  );
}

export function hostMatches(clientHost: string | undefined, hostname: string): boolean {
  if (!clientHost || clientHost.trim().length === 0) {
    return true;
  }
  const client = clientHost.trim().toLowerCase();
  const host = hostname.trim().toLowerCase();
  if (client === host) {
    return true;
  }
  return shortHostname(client) === shortHostname(host);
}

function shortHostname(hostname: string): string {
  const dot = hostname.indexOf(".");
  return dot === -1 ? hostname : hostname.slice(0, dot);
}
