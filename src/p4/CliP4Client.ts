import { spawn } from "node:child_process";
import type { P4Client, P4Result, P4RunOptions } from "./P4Client";
import { formatP4CommandLog, redactSecrets } from "./redactSecrets";

export interface CliP4ClientOptions {
  p4Path?: string;
  log?: (line: string) => void;
  defaultTimeoutMs?: number;
}

export class CliP4Client implements P4Client {
  constructor(private readonly options: CliP4ClientOptions = {}) {}

  run(command: string, args: string[] = [], options: P4RunOptions = {}): Promise<P4Result> {
    const argv: string[] = [];
    if (options.ztag) {
      argv.push("-ztag");
    }
    if (options.client) {
      argv.push("-c", options.client);
    }
    argv.push(command, ...args);

    this.options.log?.(formatP4CommandLog(command, [...(options.client ? ["-c", options.client] : []), ...args]));

    const timeoutMs = options.timeoutMs ?? this.options.defaultTimeoutMs ?? 30_000;
    const p4Path = this.options.p4Path ?? "p4";

    return new Promise((resolve, reject) => {
      const child = spawn(p4Path, argv, {
        cwd: options.cwd,
        shell: false,
        env: process.env,
      });

      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(new Error(`p4 ${command} timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      child.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
      });
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        resolve({
          stdout,
          stderr: redactSecrets(stderr),
          exitCode: code ?? 1,
        });
      });

      if (options.stdin !== undefined) {
        child.stdin.write(options.stdin);
      }
      child.stdin.end();
    });
  }
}
