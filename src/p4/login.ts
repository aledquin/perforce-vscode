import type { P4Runner } from "./p4Cli";

export type TicketResult =
  | { ok: true }
  | { ok: false; message: string };

export async function ensureTicket(
  p4: P4Runner,
  promptPassword: () => Promise<string | undefined>,
): Promise<TicketResult> {
  const status = await p4.run(["login", "-s"]);
  if (status.code === 0) {
    return { ok: true };
  }

  const password = await promptPassword();
  if (!password) {
    return {
      ok: false,
      message: "Perforce ticket is missing or expired. Log in to continue.",
    };
  }

  const login = await p4.run(["login"], { stdin: `${password}\n` });
  if (login.code !== 0) {
    return {
      ok: false,
      message: "Perforce ticket login failed. Check the password and try again.",
    };
  }

  const confirmed = await p4.run(["login", "-s"]);
  if (confirmed.code !== 0) {
    return {
      ok: false,
      message: "Perforce ticket is missing or expired. Log in to continue.",
    };
  }
  return { ok: true };
}
