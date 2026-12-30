---
name: perforce-scm-planning-scope
description: Separate current Perforce UI surfaces from later plan work. Use when asked to plan a new panel, client-map editor, depot tree, or client switcher.
---

# Planning scope

Use this skill before planning a new panel. The locked version-one plan is `docs/perforce-scm-panel-plan.md`. The locked client-map follow-up is `docs/perforce-client-map-plan.md`. Implemented behavior is the current code.

## Current shipped surface

The extension ships one Source Control provider per Perforce client. Groups inside that provider are Default, numbered changelists, shelves, and Untracked. Explorer uses a Perforce submenu. The Client Map sidebar tree edits View lines.

Discovery already reads the client View to decide mapped folders. That path is described in the client-view skill. Explorer Add to Client Map and Remove from Client Map stay later.

## Keep these surfaces separate

| Surface | Current state | Plan status |
| --- | --- | --- |
| Source Control changelist panel | Implemented | Version one |
| Client View read during discovery | Implemented as matching only | Version one discovery |
| Client View editor / workspace map panel | First ship implemented as a sidebar tree | Locked follow-up in `docs/perforce-client-map-plan.md` |
| Client switcher menu | Not implemented | Separate later task |
| Read-only depot browser | Not implemented | Immediate follow-up after v1 (mapped-path inspect, have revision, recent submitted changelists) |
| Dedicated depot sidebar tree | Implemented as `perforce.depotBrowser` | Separate from the read-only follow-up; lazy depot tree with sync, map add/remove, and file history |

A request that says "workspace view", "client map", or "client switcher" can mean more than one of those rows. Name the surface before planning.

## Plan rules for a new panel

1. Read the four SCM skills, then the client-view skill, then this skill.
2. Trust current code over skill or plan text.
3. If the request changes a locked non-goal, say which non-goal it changes. Do not silently treat the old plan as still binding, and do not silently expand into neighboring later tasks.
4. Keep depot browser, depot sidebar tree, client switcher, streams, and client creation out of a client-map plan unless the request names them.
5. A planning run produces decisions, file owners, test gaps, and open questions. It does not implement.
6. Cloud agents usually have no live `p4` and no Cursor UI. Mark those checks live-only.

## Decisions a client-map plan must lock

- UI API: sidebar tree, editor, or another view
- Which client is edited when more than one provider is active
- Whether edits are View lines only, or also Root and AltRoots
- How a directory and a single file become View lines
- Exclude, overlay, wildcard, and quoted-path behavior
- Whether save is `p4 client -o`, edit, then `p4 client -i` on stdin
- Confirmation, overlap refusal, and refresh after save
- What happens to opened files, untracked files, and sync scope after a mapping is removed
