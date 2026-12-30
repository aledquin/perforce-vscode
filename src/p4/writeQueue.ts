const WRITE_COMMANDS = new Set([
  "add",
  "edit",
  "delete",
  "revert",
  "reopen",
  "shelve",
  "unshelve",
  "submit",
  "change",
  "sync",
  "resolve",
  "login",
  "trust",
  "reconcile",
]);

export function isWriteCommand(args: string[]): boolean {
  const command = args.find((arg) => !arg.startsWith("-"));
  if (command === "client") {
    return args.includes("-i");
  }
  return command !== undefined && WRITE_COMMANDS.has(command);
}

export class WriteQueue {
  private readonly tails = new Map<string, Promise<void>>();

  enqueue<T>(client: string, work: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(client) ?? Promise.resolve();
    const run = previous.then(work, work);
    this.tails.set(
      client,
      run.then(
        () => undefined,
        () => undefined,
      ),
    );
    return run;
  }
}
