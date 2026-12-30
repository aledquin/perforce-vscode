export function readClientAssignment(text: string): string | undefined {
  for (const rawLine of text.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^P4CLIENT=(\S+)/);
    if (match?.[1]?.trim()) {
      return match[1].trim().replace(/^['"]|['"]$/g, "");
    }
  }
  return undefined;
}

export function resolveFallbackClient(input: {
  envClient?: string;
  p4SetOutput?: string;
  p4ConfigText?: string;
  settingsClient?: string;
}): string | undefined {
  const fromEnv = input.envClient?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  const fromSet = readClientAssignment(input.p4SetOutput ?? "");
  if (fromSet) {
    return fromSet;
  }
  const fromConfig = readClientAssignment(input.p4ConfigText ?? "");
  if (fromConfig) {
    return fromConfig;
  }
  const fromSettings = input.settingsClient?.trim();
  return fromSettings || undefined;
}
