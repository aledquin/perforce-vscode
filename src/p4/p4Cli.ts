import { spawn } from "node:child_process";

export type P4Result = {
  stdout: string;
  stderr: string;
  code: number;
};

export type P4Runner = {
  run(args: string[], options?: { cwd?: string }): Promise<P4Result>;
};

const DEFAULT_TIMEOUT_MS = 15_000;

export class P4Cli implements P4Runner {
  constructor(
    private readonly binary: string = "p4",
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ) {}

  run(args: string[], options?: { cwd?: string }): Promise<P4Result> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.binary, args, {
        cwd: options?.cwd,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new Error(`p4 ${args.join(" ")} timed out`));
      }, this.timeoutMs);

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({ stdout, stderr, code: code ?? 1 });
      });
    });
  }
}

export function redactP4Text(text: string): string {
  return text
    .replace(/(password\s*[:=]\s*)\S+/gi, "$1***")
    .replace(/(ticket\s*[:=]\s*)\S+/gi, "$1***");
}
