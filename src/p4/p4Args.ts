export type P4FileCommand = {
  args: string[];
  stdin?: string;
};

export function fileCommand(commandArgs: string[], files: string[]): P4FileCommand {
  if (files.length === 0) {
    return { args: commandArgs };
  }
  const commandIndex = commandArgs.findIndex((arg) => !arg.startsWith("-"));
  const args =
    commandIndex === -1
      ? [...commandArgs, "-x", "-"]
      : [...commandArgs.slice(0, commandIndex), "-x", "-", ...commandArgs.slice(commandIndex)];
  return {
    args,
    stdin: `${files.join("\n")}\n`,
  };
}
