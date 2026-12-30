export interface ResolveP4PortInput {
  env: Record<string, string | undefined>;
  readP4Set: () => Promise<string>;
  readP4Config: () => Promise<string | undefined>;
}

export async function resolveP4Port(input: ResolveP4PortInput): Promise<string | undefined> {
  const fromEnv = input.env.P4PORT?.trim();
  if (fromEnv) {
    return fromEnv;
  }

  const fromSet = readPortAssignment(await input.readP4Set());
  if (fromSet) {
    return fromSet;
  }

  const config = await input.readP4Config();
  if (config) {
    return readPortAssignment(config);
  }
  return undefined;
}

export function readPortAssignment(text: string): string | undefined {
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = line.match(/^P4PORT=(.*)$/);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return undefined;
}
