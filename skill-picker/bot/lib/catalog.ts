export type CapabilityKind = "agent" | "skill";

export type Capability = {
  id: string;
  kind: CapabilityKind;
  name: string;
  summary: string;
  useWhen: string;
  skipWhen: string;
  path: string;
};

export const capabilities: Capability[] = [
  {
    id: "coding-agent",
    kind: "agent",
    name: "Coding agent",
    summary: "Plans and carries out a multi-step code change in a repository.",
    useWhen:
      "The task is to implement, fix, refactor, or otherwise change code, tests, or docs.",
    skipWhen:
      "The task is only to look up a fact, pick a skill, or follow a known procedure.",
    path: "Cursor coding agent",
  },
  {
    id: "explore",
    kind: "agent",
    name: "Explore",
    summary: "Searches a codebase quickly and reports where something lives.",
    useWhen:
      "The task is to find files, symbols, or a short answer about how the repo is laid out.",
    skipWhen:
      "The task needs a code change, a live UI check, or a full Perforce specialist answer.",
    path: "Cursor subagent: explore",
  },
  {
    id: "computerUse",
    kind: "agent",
    name: "Computer use",
    summary: "Operates a browser or desktop UI and reports what it saw.",
    useWhen:
      "The task needs clicking, typing, or checking a rendered screen that tools cannot read.",
    skipWhen: "A file read, test, or API call can answer the question.",
    path: "Cursor subagent: computerUseV2",
  },
  {
    id: "bugbot",
    kind: "agent",
    name: "Bugbot",
    summary: "Reviews local code changes for bugs when a Bugbot-like review is requested.",
    useWhen: "The user explicitly asks for a Bugbot-like review of local changes.",
    skipWhen: "The user did not ask for that review.",
    path: "Cursor subagent: bugbot",
  },
  {
    id: "security-review",
    kind: "agent",
    name: "Security review",
    summary: "Reviews local code changes for security issues when asked.",
    useWhen: "The user explicitly asks for a security review of local changes.",
    skipWhen: "The user did not ask for a security review.",
    path: "Cursor subagent: security-review",
  },
  {
    id: "perforce-scm-guide",
    kind: "skill",
    name: "Perforce SCM guide",
    summary: "Orients on the Perforce Source Control extension and the answer shape.",
    useWhen:
      "Asked where Perforce code lives, which approach the extension uses, or how tests cover a behavior.",
    skipWhen: "The question is not about this Perforce extension.",
    path: ".cursor/skills/perforce-scm-guide/SKILL.md",
  },
  {
    id: "perforce-scm-map",
    kind: "skill",
    name: "Perforce SCM map",
    summary: "Locates extension files by concern: command, parser, provider, or test.",
    useWhen: "Asked where a Perforce command, parser, provider, or test lives.",
    skipWhen: "The question is about product scope, remaining tasks, or client View matching.",
    path: ".cursor/skills/perforce-scm-map/SKILL.md",
  },
  {
    id: "perforce-scm-approach",
    kind: "skill",
    name: "Perforce SCM approach",
    summary: "Explains CLI, providers, refresh, file commands, and logging.",
    useWhen: "Asked how the Perforce extension works.",
    skipWhen: "The question only needs a file path or a test gap list.",
    path: ".cursor/skills/perforce-scm-approach/SKILL.md",
  },
  {
    id: "perforce-scm-tests",
    kind: "skill",
    name: "Perforce SCM tests",
    summary: "Explains how tests run, what they cover, and how to find gaps.",
    useWhen: "Asked about Perforce tests, coverage, or missing checks.",
    skipWhen: "The question is about implementing a feature with no test question.",
    path: ".cursor/skills/perforce-scm-tests/SKILL.md",
  },
  {
    id: "perforce-scm-client-view",
    kind: "skill",
    name: "Perforce SCM client View",
    summary: "Explains how the extension reads and matches a client View.",
    useWhen: "Asked about client mapping, View lines, or a future client-map panel.",
    skipWhen: "The question is about changelists, submit, or unrelated UI.",
    path: ".cursor/skills/perforce-scm-client-view/SKILL.md",
  },
  {
    id: "perforce-scm-planning-scope",
    kind: "skill",
    name: "Perforce SCM planning scope",
    summary: "Keeps current UI surfaces separate from later plan work.",
    useWhen:
      "Asked to plan a new panel, client-map editor, depot tree, or client switcher.",
    skipWhen: "The request is to explain or change current shipped behavior.",
    path: ".cursor/skills/perforce-scm-planning-scope/SKILL.md",
  },
  {
    id: "perforce-scm-checklist",
    kind: "skill",
    name: "Perforce SCM checklist",
    summary: "Tracks and updates the living Perforce task list.",
    useWhen:
      "Asked what is done, what remains, what was decided, or to record progress.",
    skipWhen: "The question is a one-off code lookup with no progress tracking.",
    path: ".cursor/skills/perforce-scm-checklist/SKILL.md",
  },
  {
    id: "agent-sdk-create-agent",
    kind: "skill",
    name: "Create Agent SDK agent",
    summary: "Scaffolds a new Agent SDK agent after a short interview.",
    useWhen: "Asked to create, build, or scaffold a new agent or bot.",
    skipWhen: "The agent already exists and only needs a fix or an audit.",
    path: "Agent SDK skill: agent-sdk-create-agent",
  },
  {
    id: "agent-sdk-framework-map",
    kind: "skill",
    name: "Agent SDK framework map",
    summary: "Orients on Agent SDK layout, runtime, sessions, and invariants.",
    useWhen: "Creating, editing, or running a project with bot/agent.ts.",
    skipWhen: "The task is unrelated to an Agent SDK project.",
    path: "Agent SDK skill: agent-sdk-framework-map",
  },
  {
    id: "agent-sdk-evals",
    kind: "skill",
    name: "Agent SDK evals",
    summary: "Authors and runs defineEval cases.",
    useWhen: "Writing, fixing, seeding, or hillclimbing evals.",
    skipWhen: "The task is a one-off tool call with no eval work.",
    path: "Agent SDK skill: agent-sdk-evals",
  },
  {
    id: "agent-sdk-deploy",
    kind: "skill",
    name: "Agent SDK deploy",
    summary: "Deploys an Agent SDK project to Cursor-managed hosting.",
    useWhen: "Asked to deploy, redeploy, publish, or update a hosted agent.",
    skipWhen: "The person has not confirmed a deploy.",
    path: "Agent SDK skill: agent-sdk-deploy",
  },
  {
    id: "agent-sdk-debug",
    kind: "skill",
    name: "Agent SDK debug",
    summary: "Diagnoses a local Agent SDK agent that runs but behaves wrong.",
    useWhen: "A local agent is blank, fails reads, or returns webhook auth errors.",
    skipWhen: "The project has not been created yet.",
    path: "Agent SDK skill: agent-sdk-debug",
  },
  {
    id: "canvas",
    kind: "skill",
    name: "Canvas",
    summary: "Builds a durable standalone React canvas beside the chat.",
    useWhen:
      "The deliverable is a report, dashboard, or other artifact the user may revisit.",
    skipWhen: "The user asked for a code fix, a short answer, or a specific other tool.",
    path: "Cursor skill: canvas",
  },
];

export function listCapabilities(kind?: CapabilityKind): Capability[] {
  if (!kind) {
    return capabilities;
  }
  return capabilities.filter((entry) => entry.kind === kind);
}

export function getCapability(id: string): Capability | undefined {
  return capabilities.find((entry) => entry.id === id);
}
