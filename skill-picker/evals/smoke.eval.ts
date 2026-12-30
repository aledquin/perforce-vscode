import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description: "The picker lists the catalog before recommending a Perforce skill.",
  async test(t) {
    await t.send("Which skill should I use to find where Perforce submit is implemented?");
    t.succeeded();
    t.calledTool("list_catalog");
  },
});
