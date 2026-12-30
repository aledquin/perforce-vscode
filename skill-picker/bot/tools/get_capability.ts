import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { getCapability } from "../lib/catalog";

export default defineTool({
  description:
    "Return one catalog agent or skill by id, including when to use it and when to skip it.",
  effect: "read",
  inputSchema: z.object({
    id: z.string().min(1),
  }),
  async execute({ id }) {
    const entry = getCapability(id);
    if (!entry) {
      return { found: false, id };
    }
    return { found: true, entry };
  },
});
