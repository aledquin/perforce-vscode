import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { listCapabilities } from "../lib/catalog";

export default defineTool({
  description:
    "List the agents and skills this picker knows. Pass kind to show only agents or only skills.",
  effect: "read",
  inputSchema: z.object({
    kind: z.enum(["agent", "skill"]).optional(),
  }),
  async execute({ kind }) {
    const entries = listCapabilities(kind).map((entry) => ({
      id: entry.id,
      kind: entry.kind,
      name: entry.name,
      summary: entry.summary,
      useWhen: entry.useWhen,
    }));
    return { count: entries.length, entries };
  },
});
