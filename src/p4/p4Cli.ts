import { spawn, type ChildProcess } from "node:child_process";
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
const DEFAULT_LONG_TIMEOUT_MS = 600_000;
const DEFAULT_KILL_GRACE_MS = 2_000;

const LONG_RUNNING_COMMANDS = new Set([
  "describe",
  "fstat",
  "print",
  "reconcile",
  "shelve",
  "status",
  "submit",
  "sync",
  "unshelve",
  "where",
]);

export type P4CliOptions = {
  longTimeoutMs?: number;
  killGraceMs?: number;
};

export function p4Verb(args: string[]): string | undefined {
  return args.find((arg) => !arg.startsWith("-"));
}

export function isLongRunningP4Command(args: string[]): boolean {
  const verb = p4Verb(args);
  return verb !== undefined && LONG_RUNNING_COMMANDS.has(verb);
}

export class P4Cli implements P4Runner {
  private readonly writes = new WriteQueue();
  private readonly envOverlay: Record<string, string> = {};
  private readonly children = new Map<number, ChildProcess>();
  private defaultCwd: string | undefined;
  private disposed = false;
  private readonly longTimeoutMs: number;
  private readonly killGraceMs: number;

  constructor(
    private readonly binary: string = "p4",
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
    private readonly log?: (line: string) => void,
    options?: P4CliOptions,
  ) {
    this.longTimeoutMs = options?.longTimeoutMs ?? DEFAULT_LONG_TIMEOUT_MS;
    this.killGraceMs = options?.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
  }

  setEnv(name: string, value: string): void {
    this.envOverlay[name] = value;
  }

  setCwd(cwd: string | undefined): void {
    this.defaultCwd = cwd;
  }

  runningPids(): number[] {
    return [...this.children.keys()];
  }

  dispose(): void {
    this.disposed = true;
    for (const child of this.children.values()) {
      child.kill("SIGTERM");
    }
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
      if (this.disposed) {
        reject(new Error("Perforce command runner is stopped."));
        return;
      }

      const child = spawn(this.binary, argv, {
        cwd: options?.cwd ?? this.defaultCwd,
        env: { ...process.env, ...this.envOverlay },
        stdio: ["pipe", "pipe", "pipe"],
      });

      if (child.pid) {
        this.children.set(child.pid, child);
        this.log?.(`> pid ${child.pid}`);
      }

      let stdout = "";
      let stderr = "";
      let timedOut = false;
      let settled = false;
      const longRunning = isLongRunningP4Command(args);
      const timeoutMs = longRunning ? this.longTimeoutMs : this.timeoutMs;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let killTimer: ReturnType<typeof setTimeout> | undefined;

      const armTimer = () => {
        if (timer) {
          clearTimeout(timer);
        }
        timer = setTimeout(() => {
          timedOut = true;
          child.kill("SIGTERM");
          this.log?.(`> timed out after ${timeoutMs}ms`);
          killTimer = setTimeout(() => {
            if (!settled) {
              child.kill("SIGKILL");
            }
          }, this.killGraceMs);
        }, timeoutMs);
      };
      armTimer();

      const forget = () => {
        if (child.pid) {
          this.children.delete(child.pid);
        }
      };

      const finish = (settle: () => void) => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer) {
          clearTimeout(timer);
        }
        if (killTimer) {
          clearTimeout(killTimer);
        }
        forget();
        settle();
      };

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
        if (longRunning && !timedOut) {
          armTimer();
        }
      });
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
        if (longRunning && !timedOut) {
          armTimer();
        }
      });
      child.on("error", (error) => {
        this.log?.(redactP4Text(error.message));
        finish(() => reject(error));
      });
      child.on("close", (code) => {
        const result = { stdout, stderr: redactP4Text(stderr), code: code ?? 1 };
        for (const line of formatP4Result(result)) {
          this.log?.(line);
        }
        if (timedOut) {
          finish(() => reject(new Error(`p4 ${argv.join(" ")} timed out`)));
          return;
        }
        finish(() => resolve(result));
      });

      child.stdin.on("error", () => {
        // The child may close stdin before the file list is written.
      });
      if (options?.stdin !== undefined) {
        child.stdin.write(options.stdin);
      }
      child.stdin.end();
    });
  }
}

export function formatP4Log(args: string[], _options?: { stdin?: string }): string {
  return ["> p4", ...args.map(quoteP4Arg)].join(" ");
}

export function formatP4Result(result: P4Result): string[] {
  const lines = [`> exit ${result.code}`];
  if (result.code === 0) {
    return lines;
  }
  const stderr = redactP4Text(result.stderr).trim();
  if (stderr) {
    lines.push(...stderr.split(/\r?\n/));
  }
  return lines;
}

function quoteP4Arg(arg: string): string {
  if (arg.length > 0 && /^[A-Za-z0-9_./:@%+=,-]+$/.test(arg)) {
    return arg;
  }
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export function redactP4Text(text: string): string {
  return text
    .replace(/(password\s*[:=]\s*)\S+/gi, "$1***")
    .replace(/(ticket\s*[:=]\s*)\S+/gi, "$1***")
    .replace(/\b[0-9A-F]{32}\b/gi, "***");
}
