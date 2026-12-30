export interface ResolveP4PortInput {
  envPort?: string;
  p4SetOutput?: string;
  p4ConfigText?: string;
}

export async function resolveP4Port(input: ResolveP4PortInput): Promise<string | undefined> {
  const fromEnv = input.envPort?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  const fromSet = readPortAssignment(input.p4SetOutput ?? "");
  if (fromSet) {
    return fromSet;
  }
  return readPortAssignment(input.p4ConfigText ?? "");
}

export function readPortAssignment(text: string): string | undefined {
  for (const rawLine of text.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^P4PORT=(.*)$/);
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }
  return undefined;
}
