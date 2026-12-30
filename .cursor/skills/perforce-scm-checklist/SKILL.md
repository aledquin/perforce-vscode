---
name: perforce-scm-checklist
description: Track and update the Perforce SCM task checklist. Use when asked what is done, what remains, what was decided, or to record progress after a change.
---

# Task checklist

The living list is `docs/perforce-scm-checklist.md`. The locked product plan is `docs/perforce-scm-panel-plan.md`. The locked client-map follow-up is `docs/perforce-client-map-plan.md`. This skill keeps the checklist current. It does not rewrite either plan unless the user asks to change a locked decision.

## When to use it

- Asked what is done, what remains, or what was decided
- Asked to save, track, or update the checklist
- After a change that finishes, partially finishes, or adds a decided task
- Before proposing the next piece of work

## Read order

1. `docs/perforce-scm-checklist.md`
2. `docs/perforce-scm-panel-plan.md` for the original decided scope
3. `docs/perforce-client-map-plan.md` when the question is about the Client Map follow-up
4. The current checkout, using the map, approach, tests, client-view, and planning-scope skills
5. Recent merged PRs only when a checklist row names one

## Status rules

Use only these statuses:

- `done` — the current code or a completed live check matches the decided task
- `partial` — some of the decided behavior is present, and the missing piece is named
- `open` — decided and not done
- `deferred` — locked as later work
- `requested` — asked for, not yet locked as scope

Mark a row `done` only after checking the current checkout. Do not treat a passing `npm test` as proof that a UI, live `p4`, or Cursor check is done. If a claim needs the remote Linux host, leave the live-check row open.

## How to answer

1. Read the checklist. Do not start from memory of an earlier chat.
2. Recheck any row the question depends on against the current code.
3. If the checklist is stale, update it before answering.
4. Report open v1 items first, then later decisions, then follow-ups, then Client Map first-ship rows.
5. Keep requested work separate from locked plan work.

## How to update

Update `docs/perforce-scm-checklist.md` in the same change that finishes or adds decided work.

1. Recheck the affected rows against the current checkout.
2. Tick a finished row, or leave it unchecked and name the remaining gap.
3. Add a new row only for a decision the user locked, or for a remaining gap found against the plan or a later decision.
4. Put new original-plan gaps under **Still open from the original plan** and under **Version one from the original plan**.
5. Put later chat decisions under **Later decisions from implementation chats**.
6. Put unlocked requests under **Follow-ups and later work** as `requested`. Do not implement them from this skill.
7. Move a live check to done only after that check actually ran on the real client.
8. Refresh the **Checked against** commit and **Updated** date at the top.
9. Keep the locked plan unchanged unless the user asks to change a decision.

Do not delete history rows just because they are done. Keep done rows so later chats can see what was already decided.

## Rules

- Trust the current checkout over the checklist when they differ, then update the checklist.
- Do not treat `docs/perforce-scm-panel-plan.md` or `docs/perforce-client-map-plan.md` as implemented behavior.
- Do not add review speculation as a decided task unless the user locked it or it is a remaining plan gap.
- Keep passwords, tickets, and `P4PASSWD` out of the checklist.
