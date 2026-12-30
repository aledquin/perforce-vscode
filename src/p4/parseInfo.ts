import { parseZtagRecords } from "./parseZtag";

export interface P4Info {
  userName: string;
  clientName: string;
  clientHost: string;
  clientRoot: string;
  serverAddress: string;
}

export function parseInfoZtag(output: string): P4Info | undefined {
  const record = parseZtagRecords(output)[0];
  if (!record) {
    return undefined;
  }
  return {
    userName: record.userName ?? "",
    clientName: record.clientName ?? "",
    clientHost: record.clientHost ?? "",
    clientRoot: record.clientRoot ?? "",
    serverAddress: record.serverAddress ?? "",
  };
}
