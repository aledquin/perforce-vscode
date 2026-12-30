const SECRET_ENV_KEYS = new Set(["P4PASSWD", "P4TICKETS"]);

export interface CommandLogOptions {
  stdin?: string;
  env?: Record<string, string | undefined>;
}

export function formatP4CommandLog(
  command: string,
  args: string[] = [],
  _options?: CommandLogOptions,
): string {
  const safeArgs: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "-P") {
      safeArgs.push("-P", "<redacted>");
      index += 1;
      continue;
    }
    safeArgs.push(arg);
  }
  return ["p4", command, ...safeArgs].join(" ").trim();
}

export function redactSecrets(text: string): string {
  return text
    .replace(/-P\s+\S+/g, "-P <redacted>")
    .replace(/\b[0-9A-F]{32}\b/gi, "<redacted-ticket>")
    .replace(/\bP4PASSWD=\S+/gi, "P4PASSWD=<redacted>")
    .replace(/\bpassword\b.*$/gim, "password <redacted>");
}

export function envWithoutSecrets(
  env: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const copy: Record<string, string | undefined> = { ...env };
  for (const key of SECRET_ENV_KEYS) {
    if (key in copy) {
      delete copy[key];
    }
  }
  return copy;
}
