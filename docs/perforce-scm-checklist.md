# Perforce SCM task checklist

Living task list for decided work. The locked product plan stays in `docs/perforce-scm-panel-plan.md`. The locked client-map follow-up stays in `docs/perforce-client-map-plan.md`. This file records what was decided, what landed, and what is still open.

**Checked against:** `cursor/depot-browser-f368` after Depot Browser implementation  
**Updated:** 2026-12-30

Status values: `done`, `partial`, `open`, `deferred`, `requested`.

When code and this checklist disagree, trust the code and update this file.

## Still open from the original plan

- [ ] Show Submit and Edit Description on the Default group. Those menus currently require group state `pending`, while Default uses `default`. Plan sections 1.6 and 2.1.
- [ ] Add Open for Delete to the Source Control file menu for unopened depot files. Explorer and editor title already have it. Plan section 1.4.
- [ ] Tighten Explorer Edit and Delete so they appear only for depot files that are not opened, including read-only files. Decisions 2 and 9.
- [ ] Let the first-save auto-open prompt name a numbered changelist, not only default. Decision 12.
- [ ] Give the status bar a shortcut to common file actions. It currently shows client name and connection, and click only refreshes. Plan section 1.7.
- [ ] Surface submit server errors in the Source Control view as well as the notification and Output log. Plan section 1.6.
- [ ] Match client Host to both short hostname and FQDN. Discovery currently requires an exact host string. Decision 6.
- [ ] Finish discovery fallback: `P4CLIENT` from the environment and `P4CONFIG`, not only the `perforce.client` setting. Plan sections 1.1 and 4.4.
- [ ] Add plan section 6.2 integration tests against a local `p4d` on the remote Linux host.
- [ ] Run the plan section 6.3 Cursor checks on Alvaro's day-to-day server and client, including symlink workspaces and large-tree status/sync. Decision 23.
- [ ] Fix the four Bugbot findings left after PR #20: depot-correct sync retry, flat-folder re-split, coalesced refresh after a failed refresh, and serial per-child status scans.

## Version one from the original plan

- [x] Build a new extension from scratch. Decision 1.
- [x] Run on the remote Linux host; install the VSIX there. Decisions 17 and 18.
- [x] Resolve `P4PORT`, then ticket login, then client discovery. Decisions 6 and 14.
- [ ] Match Explorer folders to Root, Host, AltRoots, and view. Decision 6. Partial: host match is exact.
- [x] One provider per client; refuse overlapping mappings. Decision 13.
- [x] Show opened and pending-changelist files only, plus Untracked. Decisions 3 and 21.
- [x] Default and numbered changelists, create button, empty lists visible. Decisions 7 and 8.
- [x] Changelist chooser: default, numbered, and + new changelist. Decision 10.
- [ ] Git-style Source Control menus and Explorer Perforce submenu. Decisions 2 and 9. Partial: Default group and SCM Delete.
- [x] Click-to-diff and gutter quick-diff against have. Plan section 1.2.
- [x] Move, revert with confirm, edit numbered descriptions. Plan sections 1.3 and 1.4.
- [ ] Auto-open prompt on first save, remember the choice. Decision 12. Partial: always names default.
- [x] Shelve, unshelve, delete shelf, shelve-and-revert, shelved diffs. Plan section 1.5.
- [ ] Submit default from the input box; numbered from the group. Plan section 1.6. Partial: Default group toolbar.
- [x] Block submit for empty description, empty files, or unresolved files. Decision 15.
- [x] Simple resolve: yours, theirs, merge. Decision 15.
- [x] Path-scoped sync of open folders, never a bare client sync. Decision 16.
- [x] Output channel with exact `p4` commands; secrets omitted. Plan section 1.7.
- [ ] Status bar: client, connection, file-action shortcut. Plan section 1.7. Partial: refresh only.
- [x] Diff current file against a chosen revision. Plan section 1.7.
- [x] Git and Perforce providers can coexist. Decision 20.
- [x] Private Linux VSIX for internal rollout. Decision 19.
- [ ] Unit tests first; `p4d` integration; Cursor manual checks. Plan section 6 and decision 23. Partial: unit tests only.
- [x] Skip Agent and Composer awareness in v1. Decision 22.
- [x] Individual-user audience; no studio or exclusive-checkout workflow. Decision 5.
- [x] Empty states for missing `p4`, ticket, client, or mapping. Plan section 1.1.
- [x] Ticket-only auth; SSO later. Decision 14.

## Later decisions from implementation chats

- [x] Cover the full v1 changelist happy path, not connect-only. PR #2.
- [x] Git-style title icons: refresh, sync, add changelist. PR #4.
- [x] Inline SCM actions as icons; keep the panel open across refresh. PR #5.
- [x] Idle rows as colored letters: D red, A green, M mustard, U blue. PR #6.
- [x] Build a Linux VSIX on each meaningful change.
- [x] Show dirty depot files with no checkout in Untracked. PR #12.
- [x] Log every `p4` command in the Output channel. PR #13.
- [x] Numbered descriptions in a text editor; one input box for default submit. PRs #14, #15, and #18.
- [x] Batch file lists with `p4 -x`, run reads in the background, track PIDs. PR #15.
- [x] Keep one Source Control provider per client; changelists stay groups. PR #15.
- [x] Specialist skills for map, approach, tests, and gap finding. PR #16.
- [x] Refresh those skills and add client-view and planning-scope guides. PR #21.
- [x] Save the living task checklist and a skill that tracks and updates it. PR #22.
- [x] Lock the client-map follow-up plan. View lines only, tree actions first. PR #23.
- [x] Track the locked client-map plan on the living checklist. PR #25.
- [x] Resolve symlink workspace paths to the real client path. PR #19.
- [ ] Keep status and sync alive on large workspaces. PR #20. Partial: Bugbot follow-ups still open.
- [ ] Hold Open VSX; keep using the private VSIX. Publication check. Open VSX still deferred.

## Follow-ups and later work

- [ ] Immediate follow-up after v1: read-only depot browser with mapped paths, have revision, recent submitted changelists, and read-only file revisions. Decision 11. This is not the dedicated sidebar tree.
- [ ] Later: client switcher menu at the top of the Perforce Source Control panel. v1 keeps one provider per client.
- [x] Dedicated Perforce sidebar depot tree (`perforce.depotBrowser`): lazy `depots`/`dirs`/`files`, Sync, Add to map view, Remove from map view, file history on files. Live Cursor checks stay open.
- [ ] Publish to Open VSX when the extension is stable enough for others. Decision 19.
- [ ] Locked follow-up: Client Map panel to add or remove files or tree directories from the current client's View. Plan is locked in `docs/perforce-client-map-plan.md`. First-ship code is in this branch. Live Cursor checks stay open.
- [ ] Later: Explorer Add to Client Map and Remove from Client Map. Decision 12 of the client-map plan. First ship uses tree actions only.
- [ ] Deferred: annotate, richer resolve, streams, labels, review integration, studio and binary workflows.
- [ ] Deferred: SSO, Windows and macOS packages, Agent and Composer awareness.

## Client Map first ship

Locked in `docs/perforce-client-map-plan.md`. Rechecked against this branch: the Client Map tree, View-only save, matcher exclude fix, and fallback View mapping are in the code. Live Cursor and `p4` checks stay open.

- [x] Fix subdirectory exclude matching so Remove can hide a folder under a broader include. Decision 9.
- [x] Parse and show View, View0, exclude, and overlay lines in spec order. Decision 1.
- [x] Ship the sidebar Client Map tree on the stable views API. Decision 1.
- [x] Edit View lines only. Root and AltRoots stay read-only. Decisions 2 and 3.
- [x] Add uses the client that claims the path when several providers are active, otherwise asks. Never default to the first session. Decision 4.
- [x] Directory add writes `/...`. File add does not. Depot path comes from `p4 where`, then the parent View line, then a prompt. Decisions 5 and 13.
- [x] Remove deletes an exact include, otherwise appends an exclude. Removing an exclude restores the broader include. Refuse to delete the last include. Confirm first. Decisions 6 and 10.
- [x] Show quoted paths and extra wildcards. Refuse add or remove until matching can keep those paths intact. Decision 7.
- [x] Save with `p4 client -o`, edit View, `p4 client -i` on stdin. Queue the write, refuse overlap, refresh after success. Decision 8.
- [x] Keep View and AltRoots on the `perforce.client` fallback. Decision 11.
- [x] After remove, do not revert or delete local files. Hide unmapped rows. Leave opened files opened on the server. Decision 10.
- [x] First-ship unit tests from the client-map plan: View parse, discovery View copy, fallback View, add and remove line edits, subdirectory exclude, overlap refusal, spec round-trip, `client -i` stdin, failed save does not refresh.

## Live checks still needed on the real client

- [ ] Install the current Linux VSIX on the remote host and confirm login, discovery, and one provider per client.
- [ ] Confirm changelist groups, Untracked, dirty files, shelves, submit, and path-scoped sync.
- [ ] Confirm Explorer and Source Control menus, changelist chooser, and auto-open prompt.
- [ ] Confirm symlink workspaces resolve to the real client path for Open for Edit and related commands.
- [ ] Confirm large-tree refresh and Sync Open Folders no longer die at 15 seconds.
- [ ] Confirm Client Map add of a directory, refresh, and the new mapped folder in Source Control.
- [ ] Confirm Client Map remove of a subdirectory, and that the folder leaves Source Control.
- [ ] Confirm a refused Client Map overlap.
- [ ] Confirm the Client Map tree in Cursor.
- [ ] Confirm the Depot sidebar tree is collapsed, expands one level, and is not the Client Map view.
- [ ] Confirm depot/directory/file Sync, Add to map view, and Remove from map view, and File history on files only.
