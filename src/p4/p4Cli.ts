import { spawn } from "node:child_process";
import { isWriteCommand, WriteQueue } from "./writeQueue";

export type P4Result = {
  stdout: string;
  stderr: string;
  code: number;
};

export type P4RunOptions = {
  cwd?: string;
  stdin?: string;
  client?: string;
};

export type P4Runner = {
  run(args: string[], options?: P4RunOptions): Promise<P4Result>;
};

const DEFAULT_TIMEOUT_MS = 15_000;

export class P4Cli implements P4Runner {
  private readonly writes = new WriteQueue();
  private readonly envOverlay: Record<string, string> = {};
  private defaultCwd: string | undefined;

  constructor(
    private readonly binary: string = "p4",
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
    private readonly log?: (line: string) => void,
  ) {}

  setEnv(name: string, value: string): void {
    this.envOverlay[name] = value;
  }

  setCwd(cwd: string | undefined): void {
    this.defaultCwd = cwd;
  }

  run(args: string[], options?: P4RunOptions): Promise<P4Result> {
    const client = options?.client ?? "default";
    if (isWriteCommand(args)) {
      return this.writes.enqueue(client, () => this.spawnP4(args, options));
    }
    return this.spawnP4(args, options);
  }

  private spawnP4(args: string[], options?: P4RunOptions): Promise<P4Result> {
    const argv = options?.client ? ["-c", options.client, ...args] : args;
    this.log?.(formatP4Log(argv, { stdin: options?.stdin }));

    return new Promise((resolve, reject) => {
      const child = spawn(this.binary, argv, {
        cwd: options?.cwd ?? this.defaultCwd,
        env: { ...process.env, ...this.envOverlay },
        stdio: ["pipe", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new Error(`p4 ${argv.join(" ")} timed out`));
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
        resolve({ stdout, stderr: redactP4Text(stderr), code: code ?? 1 });
      });

      if (options?.stdin !== undefined) {
        child.stdin.write(options.stdin);
      }
      child.stdin.end();
    });
  }
}

export function formatP4Log(args: string[], _options?: { stdin?: string }): string {
  return ["p4", ...args].join(" ");
}

export function redactP4Text(text: string): string {
  return text
    .replace(/(password\s*[:=]\s*)\S+/gi, "$1***")
    .replace(/(ticket\s*[:=]\s*)\S+/gi, "$1***")
    .replace(/\b[0-9A-F]{32}\b/gi, "***");
}
