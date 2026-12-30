export type ZtagRecord = Record<string, string>;

export function parseZtagRecords(output: string): ZtagRecord[] {
  const records: ZtagRecord[] = [];
  let current: ZtagRecord | undefined;

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, "");
    if (line.startsWith("... ")) {
      if (!current) {
        current = {};
      }
      const rest = line.slice(4);
      const space = rest.indexOf(" ");
      const key = space === -1 ? rest : rest.slice(0, space);
      const value = space === -1 ? "" : rest.slice(space + 1);
      current[key] = value;
      continue;
    }
    if (line.trim() === "" && current) {
      records.push(current);
      current = undefined;
    }
  }

  if (current) {
    records.push(current);
  }
  return records;
}

export function numberedFields(record: ZtagRecord, prefix: string): string[] {
  const values: string[] = [];
  for (let index = 0; ; index += 1) {
    const value = record[`${prefix}${index}`];
    if (value === undefined) {
      break;
    }
    values.push(value);
  }
  return values;
}
