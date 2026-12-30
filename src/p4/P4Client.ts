export interface P4RunOptions {
  cwd?: string;
  stdin?: string;
  ztag?: boolean;
  client?: string;
  timeoutMs?: number;
}

export interface P4Result {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface P4Client {
  run(command: string, args?: string[], options?: P4RunOptions): Promise<P4Result>;
}
