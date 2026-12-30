---
name: perforce-scm-guide
description: Orient on the Perforce Source Control extension. Use when asked where code lives, which approach the extension uses, how tests cover a behavior, or what decided work remains.
---

# Perforce SCM guide

Use this skill to explain the repository. Do not start from memory of an earlier chat.

## Answer shape

1. Name the behavior in one sentence.
2. Point to the files that own it, using the map skill.
3. State the approach the code uses, using the approach skill.
4. Name the tests that cover it, and the gap if none do, using the tests skill.
5. If asked what is untested, run the gap procedure in the tests skill. Do not equate a passing `npm test` with coverage.
6. If the question is about a change, say which tests would fail and which behavior is still only checked by hand.
7. If asked what is done, what remains, or to update progress, use the checklist skill and `docs/perforce-scm-checklist.md`.
8. If the question is about client View, mapping, or a workspace/client-map panel, also use the client-view skill.
9. If the question is about a new panel, later work, or plan scope, also use the planning-scope skill.

## Read order

1. `.cursor/skills/perforce-scm-map/SKILL.md`
2. `.cursor/skills/perforce-scm-approach/SKILL.md`
3. `.cursor/skills/perforce-scm-tests/SKILL.md`
4. `.cursor/skills/perforce-scm-checklist/SKILL.md` and `docs/perforce-scm-checklist.md` when the question is about decided work, remaining tasks, or progress
5. `.cursor/skills/perforce-scm-client-view/SKILL.md` when the question involves client View, mapping, or a map editor
6. `.cursor/skills/perforce-scm-planning-scope/SKILL.md` when the question involves a new panel or later product scope
7. The source and test files those skills name
8. `docs/perforce-scm-panel-plan.md` only when the question is about intended product scope

## Rules

- Trust the current checkout over the skill text when they differ.
- Do not invent Perforce server output. Say when a claim needs a live `p4` run.
- Do not treat `docs/perforce-scm-panel-plan.md` as implemented behavior. It is the plan.
- Keep passwords, tickets, and `P4PASSWD` out of any example log.
- Keep planning separate from implementation. A planning request produces decisions and a plan. It does not change extension code.
