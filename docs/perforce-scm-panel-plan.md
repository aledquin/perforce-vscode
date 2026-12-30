# Perforce Source Control Panel for Cursor

**Owner:** Alvaro Quintana Carvacho  
**Status:** Draft for review  
**Scope:** Planning only. No implementation in this document.

This plan describes a Cursor source control panel for Perforce, modeled on the Git sidebar. The panel should feel native to Cursor: same Source Control view, same click-to-diff habit, same submit-from-the-input-box flow. Perforce stays changelist-centric underneath.

---

## 1. Core happy-path features (v1)

Ship the daily loop first. A developer opens folders in the Cursor Explorer, sees what is open, groups work into changelists, shelves when needed, and submits.

### 1.1 Connect and refresh

- Run the extension on the remote Linux host where the Perforce client and workspace live. Cursor on Windows connects by SSH remote. Explorer folders, client auto-discovery, and all `p4` commands execute in that remote Linux environment.
- Base client root and workspace mapping on the folders open in the Cursor / VS Code Explorer.
- Resolve `P4PORT` from the environment, `p4 set`, or `P4CONFIG` before `p4 login`. Login cannot proceed without a server address.
- After `P4PORT` is known, connect to the server and establish a ticket with `p4 login` before any client listing or other `p4` commands. If the ticket is missing or expired, show a clear error path and prompt ticket login.
- After the ticket is valid, discover the Perforce client from the current user plus the real filesystem paths of those Explorer folders, using `p4 clients -u <user>` and matching Root, Host, AltRoots, and the client view to those paths.
- After the client name is known, run `p4 -c <client> info` and `p4 client -o <client>` to obtain server address, user, client root, and depot view.
- Use `P4CONFIG`, `p4 set`, or environment values only as fallback when auto-discovery cannot complete.
- Activate one Source Control provider per Perforce client. A single Explorer root mapped to one client uses that client's provider. If an Explorer root maps to multiple clients, show each client's provider separately. Multiple clients mapped to different folders can live under the same Explorer root. Each client's provider covers only its own mapped folder path. Files under the shared Explorer root that belong to one client's mapping are handled by that client's provider. Files outside any client's mapping are not shown by any Perforce provider. If the same file path could map to two clients, that overlapping client view is unsupported in version one. The extension assumes client mappings do not overlap on the same path.
- Show a clear empty state when `p4` is missing, the ticket is missing or expired, no matching client is found, or the Explorer folders cannot be mapped.
- Refresh on demand, after SCM actions, and after file-system changes (debounced).
- Version one uses ticket login only. Single sign-on is a later addition.

v1 aligns the client root with the Explorer folder structure. A full client editor, client switcher, and stream remapping stay follow-ups.

### 1.2 View changed files

- List files that are checked out or belong to a pending changelist: add, edit, delete, move/rename, integrate.
- Show an Untracked group, similar to Git’s Untracked section. Query it with folder-scoped `p4 status -a` or `p4 reconcile -n -a` under the open Explorer folders. Honor `P4IGNORE` and `.p4ignore`. Untracked lists files present on disk under those folders that are not in the depot. Do not list the whole workspace, and do not list every unopened depot file.
- Keep unmodified depot files that are already in the client and not opened out of the changelist groups and out of Untracked. The Untracked group is the explicit exception to the opened-files-only list.
- Decorate each row with action, path, and unresolved/conflict state.
- Click a file to open a diff against the have revision (the revision the client currently has).
- Provide gutter quick-diff against that same have revision.
- Support multi-select for revert, move, shelve, and open.

### 1.3 Pending changelists

- Support both the default changelist and numbered (custom) changelists in version one.
- Show the default changelist plus each numbered pending changelist as its own group in the Source Control view. Show the Untracked group alongside those pending changelist groups.
- Label groups with changelist number and the first line of the description.
- Show file counts per group.
- Include a Source Control button to create a new numbered changelist.
- Offer changelist operations from the Source Control right-click context menu, matching Git’s right-click pattern for stage, commit, stash, and sync.
- Move files between changelists (the Perforce equivalent of staging a subset of work).
- Keep empty numbered changelists visible so they can be edited or deleted.
- When a user right-clicks a file to open or add it, show a changelist chooser: the default pending changelist, each available pending numbered changelist, and **+ new changelist**. The chosen changelist is where the file is opened.

### 1.4 Open and edit a changelist

- Open a file for add or edit from the Explorer file context menu, and also from the Source Control right-click menu, editor title, or command palette.
- Explorer context menus use Explorer context, not `scmResourceState`. Show a Perforce submenu filtered by file state. Add appears only for files not in the depot. Edit or Open for Edit appears for depot files that are not opened, including read-only files. Submit appears only for opened files. Resolve appears only for unresolved files.
- After add or edit is chosen from a right-click in Explorer or Source Control, show the changelist chooser with the default pending changelist, each available pending numbered changelist, and **+ new changelist**. The chosen changelist is where the file is opened.
- Open a file for delete from the Explorer right-click menu, Source Control right-click menu, editor title, or command palette.
- On the first save of a mapped file that is not yet open in Perforce, prompt whether to open it automatically. State which changelist the file will land in, default or a specific numbered one, before the user confirms. Remember the user's choice afterward. Read-only files that are not opened do not trigger the auto-open prompt, because they cannot be saved as edits. Offer an explicit Edit or Open for Edit action so those files can still be opened.
- Auto-open on create and delete stays behind settings.
- Edit the changelist description in a dedicated editor or input, then save the spec.
- Revert selected files or a whole changelist, with a confirmation for destructive reverts.
- Keep the simple resolve path for version one: list unresolved files and offer accept yours, accept theirs, or accept merge. Submit stays blocked while files remain unresolved. A full merge editor is not required for version one and can be added later.

### 1.5 Shelve

- Shelve a changelist or a selection of files.
- Show shelved files under the same changelist, in a Shelved subgroup or sibling group.
- Diff a shelved file against the depot base and against the working file.
- Unshelve into the pending changelist.
- Delete a shelf after confirmation.
- Shelve-and-revert as a single action for parking work.

### 1.6 Submit

- Submit a numbered changelist from the group toolbar.
- Submit the default changelist from the Source Control input box (Ctrl+Enter / Cmd+Enter), using the typed text as the description.
- Block submit when the description is empty, files are unresolved, or the changelist is empty.
- Show server errors (out of date, permission, submit rejected) in the SCM view and output log.
- Refresh pending groups after a successful submit.

### 1.7 Companion actions that make the happy path usable

These are small, but the five features above stall without them:

- Sync to latest from the Source Control title menu. Always pass an explicit path: the selected or open folders or files. Never run a bare sync of the whole client. Limit sync to only the folders open in Cursor.
- Status bar item: client name, connection, and a shortcut to common file actions.
- Output channel with the exact `p4` commands and server messages.
- Diff against a chosen revision for the current file.

---

## 2. Mapping Perforce to the Git sidebar

Git’s UI is file-centric: working tree, index, commit, stash, branches. Perforce is changelist-centric: files are opened into a changelist, the changelist is the unit of submit, and shelves park that unit. The panel should keep Git’s layout and put Perforce meaning on the same controls.

| Git sidebar | Perforce panel | Notes |
|---|---|---|
| Changes (working tree) | Default changelist (opened files only) | Work that is opened and not yet moved to a numbered changelist. |
| Untracked | Untracked | Folder-scoped `p4 status -a` or `p4 reconcile -n -a`. Files on disk under the open Explorer folders that are not in the depot. Honors `P4IGNORE` / `.p4ignore`. |
| Staged Changes (index) | Numbered pending changelists | The submit unit. Moving a file into a numbered changelist is the staging equivalent. |
| Stage / Unstage | Move to changelist / Move to default | Same gesture, different server model. |
| Commit message + Commit | Changelist description + Submit | Input box submits the default changelist. Numbered changelists submit from the group. |
| Stash | Shelve | Shelf keeps a copy on the server. Shelve-and-revert parks local work. Unshelve restores it. |
| Discard | Revert | Restores the have revision. Confirm before revert. |
| Branches | Depot browser | Browse depot paths, recent submitted changelists, and the current client view. This ships as the immediate follow-up after v1. Streams and client switching stay later. |
| Fetch / Pull | Sync | Always passes an explicit path for the selected or open folders or files. Never a bare sync of the whole client. |
| Push | Submit | Perforce submit is the publish step. |
| Commit graph / history | Submitted changelist list in the depot browser | Immediate follow-up after v1: number, user, date, description, files. |

### 2.1 Pending changelists as the staging equivalent

Git staging answers: “which files go into the next commit?” Perforce answers the same question with changelists. A numbered pending changelist is a named, described, submit-ready set. The default changelist is the unstaged pile.

UI consequences:

- One Source Control group per pending changelist, default first. Version one shows both the default changelist and numbered changelists.
- A Source Control title button creates a new numbered changelist.
- Right-clicking a file or changelist in the Source Control view opens a context menu of relevant Perforce actions, the same way Git exposes stage, commit, stash, and sync on right-click. Menus filter by file state.
- Explorer right-click uses Explorer context and a Perforce submenu, not `scmResourceState`. The submenu is filtered by file state: add, edit, delete, move to changelist, shelve, revert, diff, submit, resolve.
- File context menu: add only for files not in the depot; Edit or Open for Edit for depot files that are not opened, including read-only files; submit only for opened files; resolve only for unresolved files.
- Choosing add or edit from that menu opens the changelist chooser: default pending changelist, each available pending numbered changelist, and **+ new changelist**. The chosen changelist is where the file is opened.
- Changelist context menu: create new changelist, submit, shelve, unshelve, revert, edit description, delete empty numbered changelist.
- Inline Move action on files, matching Git’s Stage action placement.
- Group toolbar: Submit, Shelve, Revert, Edit Description, Delete (empty numbered lists only).
- The input box belongs to the default changelist, the same way Git’s input box belongs to the next commit.

### 2.2 Shelving as stashing

Git stash saves local work and can restore it later. Perforce shelve saves opened file content on the server under a changelist. The panel should present shelves as parked work attached to that changelist, with Unshelve as the restore action.

Keep the mapping honest in the UI copy: use **Shelve** and **Unshelve**, with a tooltip that says this is the stash equivalent. Individual Perforce users already know these verbs.

### 2.3 Depot browser as branches

Git’s branch picker answers: “which line of development am I on, and what else exists?” In a classic Perforce depot, that answer is the depot path and the submitted history. The read-only depot browser is the branches analogue. Version one ships the changelist happy path first. The depot browser comes right after as an immediate follow-up, not in the first ship.

When that follow-up lands, it includes:

- Tree of depot paths mapped by the current client.
- Current have revision / last synced change for the client.
- Recent submitted changelists for the mapped paths.
- Open a submitted changelist to see its files and descriptions.
- Open a depot file revision in a read-only editor.

This is browse-and-inspect. Stream graphs, switch-stream, and client remapping stay later. A dedicated Perforce sidebar tree, similar to the file Explorer but for depot navigation, is a separate later task. It is distinct from this immediate read-only depot browser follow-up.

### 2.4 Where the Git metaphor stops

- A file is opened on the server before it is edited. Add, edit, move to changelist, and other file-level Perforce actions start from the Explorer context menu as well as Source Control. The Source Control view then lists that opened file under its pending changelist.
- Out-of-date submits are first-class errors.
- v1 diffs assume text files. Binary-heavy assets, exclusive checkout, and Unreal-style workflows can be revisited later if needed.
- Explorer folders define the local root the user sees. A Perforce client is still a server-side spec. v1 resolves `P4PORT` first, then logs in, then lists clients with `p4 clients`, matching Root, Host, AltRoots, and the client view, then reads the chosen client's details with `p4 info` and `p4 client -o`.
- v1 uses one Perforce provider per Perforce client. Each client gets its own provider. A single Explorer root mapped to one client uses that client's provider. If an Explorer root maps to multiple clients, show each client's provider separately. Multiple clients mapped to different folders can live under the same Explorer root. Each client's provider covers only its own mapped folder path. Files under the shared Explorer root that belong to one client's mapping are handled by that client's provider. Files outside any client's mapping are not shown by any Perforce provider. Overlapping client views on the same path are unsupported in version one.
- A menu at the top of the Perforce Source Control panel to select or switch between different Perforce clients is explicitly out of scope for the first version and should be tracked as a separate later task, similar to the dedicated Perforce sidebar tree. Version one keeps one provider per Perforce client.
- When a folder is both a Git repo and a Perforce client, show both providers. The Git Source Control provider and the Perforce provider coexist on the same folder, each showing its own files and changelists independently.

---

## 3. Non-goals for v1

Defer these so the happy path can ship and stay stable:

- **Streams:** stream graph, switch stream, merge down/copy up, stream specs.
- **Workspaces / clients:** a full client editor, client switcher, or stream remapping UI. v1 derives the client root from Explorer folders. It does not ship P4V-style workspace management.
- **Labels:** create, sync to label, list labels.
- **Jobs, Swarm / Helix review, and code review workflows.**
- **Branch specs, remote depots, and distributed Perforce (DVCS: clone, push, fetch remotes).**
- **Admin:** users, groups, protections, triggers, typemap editing.
- **Advanced integrate:** full branch/integrate UI, cherry-pick across depots.
- **Interactive resolve / merge tool** beyond a minimal unresolved-file path.
- **Reconcile workspace** as a full P4V-style preview. v1 Source Control lists checked-out and pending-changelist files, plus the Untracked group.
- **Changelist search across the whole depot.** Recent submitted history belongs to the immediate depot-browser follow-up, not v1.
- **Time-lapse, annotate / blame, and GitLens-style history overlays.**
- **Agent / MCP automation** (auto-checkout for AI edits, changelist planning). Skip Agent and Composer awareness for version one. The extension works as a normal source control provider. Defer Agent and Composer integration until there is demand.
- **Creating a Perforce server or sample depot.**
- **Read-only depot browser:** browse-and-inspect of mapped paths and recent submitted changelists. Version one ships the changelist happy path first. This browser comes right after as an immediate follow-up, not in the first ship.
- **Dedicated Perforce sidebar tree:** a depot-oriented tree view in the sidebar, similar to the file Explorer but for Perforce, for browsing and navigating the depot. This is explicitly out of scope for the first version and should be tracked as a separate later task. It is distinct from the immediate read-only depot browser follow-up.
- **Perforce client switcher menu:** a menu at the top of the Perforce Source Control panel to select or switch between different Perforce clients. This is explicitly out of scope for the first version and should be tracked as a separate later task, similar to the dedicated Perforce sidebar tree. Version one keeps one provider per Perforce client.
- **Studio and binary-heavy workflows:** Unreal, large binaries, exclusive checkout, and strict triggers. v1 is for individual users. Each user works with their own Perforce client and changelists independently. Revisit studio concerns later if needed.

Follow-up candidates, in likely order: read-only depot browser (immediate follow-up after v1), Perforce client switcher menu at the top of the Source Control panel, annotate, richer resolve, dedicated Perforce sidebar depot tree, streams, labels, review integration, studio and binary-heavy workflows.

---

## 4. Technical approach

### 4.1 Product shape

Build a new Cursor / VS Code extension from scratch that registers a Source Control provider. Cursor uses the VS Code extension API, so the Git sidebar, resource groups, menus, input box, and quick diff are available without a custom workbench. Study existing extensions for patterns (see 4.8).

Ship both: a private VSIX for immediate internal rollout on the remote Linux host, and publishing to Open VSX when the extension is stable enough for others. Version one packaging targets Linux only. Windows and macOS packages can be added later. Install the VSIX or extension on the remote Linux host, not on the local Windows machine.

### 4.2 Extension API

Use the stable SCM API as the primary surface:

- `vscode.scm.createSourceControl(id, label, rootUri)` per Perforce client. A single Explorer root mapped to one client uses that client's provider. If an Explorer root maps to multiple clients, create one provider per client. Each provider's `rootUri` is that client's mapped folder path. Overlapping client mappings on the same path are unsupported in version one.
- One `SourceControlResourceGroup` per pending changelist, plus an Untracked group scoped to the open Explorer folders.
- A Shelved group per changelist that has a shelf (stable API has no nested groups; sibling groups keep v1 on stable APIs).
- `SourceControlResourceState` per file: URI, decorations, `contextValue`, click command to diff.
- `quickDiffProvider` plus a `TextDocumentContentProvider` for have-revision and shelved content (`p4-have:` / `p4-shelve:` schemes).
- `inputBox` + `acceptInputCommand` for default-changelist submit.
- Menus: `scm/title`, `scm/resourceGroup/context`, `scm/resourceState/context`, `scm/resourceFolder/context` for Source Control. Explorer uses `explorer/context` and a Perforce submenu. Do not rely on `scmResourceState` in Explorer.
- Right-click context menus on Source Control files and changelist groups carry the Perforce actions, mirroring Git’s `scm/resourceState/context` and `scm/resourceGroup/context` menus.
- Explorer file right-click carries a Perforce submenu filtered by file state.
- File context menu: add only for files not in the depot; Edit or Open for Edit for depot files that are not opened, including read-only files; submit only for opened files; resolve only for unresolved files.
- Choosing add or edit from that menu opens the changelist chooser: default pending changelist, each available pending numbered changelist, and **+ new changelist**. The chosen changelist is where the file is opened.
- Changelist context menu: create new changelist, submit, shelve, unshelve, revert, edit description, delete empty numbered changelist.
- A `scm/title` button creates a new numbered changelist.
- Commands for refresh, sync, open, revert, move, shelve, unshelve, submit, login, and create changelist.
- File watchers and editor save events to refresh. On the first save of a mapped unopened file that can be saved as an edit, prompt for auto-open, state the target changelist, and persist the choice. Read-only unopened files do not trigger that prompt. Those files use the explicit Edit or Open for Edit action.

Stay on stable APIs for v1. Proposed APIs (SCM history provider, nested resource groups) can improve the depot-browser follow-up and shelf nesting later. Cursor’s proposed-API policy needs a check before relying on them.

Study the reference implementations in section 4.8 before writing the SCM adapter.

### 4.3 Perforce integration: CLI first

**Recommendation for v1: spawn the official `p4` CLI.**

Reasons:

- User machines already have `p4`, tickets, `P4TRUST`, `P4CONFIG`, and charset settings.
- Existing VS Code Perforce extensions use this path, so the new extension can match familiar CLI behavior.
- No native addon rebuilds across Cursor’s Electron / Node versions.
- Commands needed for v1 are well covered: `info`, `clients`, `client`, `login`, `set`, `opened`, `change`, `changelist`, `describe`, `diff`, `print`, `add`, `edit`, `delete`, `revert`, `reopen`, `shelve`, `unshelve`, `submit`, `sync`, `fstat`, `status`, `reconcile`, `dirs` / `files`.

Implementation notes:

- Run `p4 -ztag` for structured records. Parse tagged output into typed results.
- Use text mode only where tagged output is a poor fit (unified diffs).
- Pipe specs on stdin for `p4 change -i` and similar form commands.
- Serialize write commands per client. Allow concurrent reads with a small queue.
- Time out hung commands. Surface stderr in the output channel.
- Never log passwords or ticket values.

**P4 API bindings as a later option.** Native bindings (P4API via a Node addon, or a small helper process) give persistent connections and structured specs. They add packaging cost (platform binaries, Electron ABI, OpenSSL). Keep a `P4Client` interface in v1 so a binding backend can replace the CLI without rewriting the SCM UI.

Suggested internal layers:

1. **P4Client:** `run(command, args, options)` returning tagged records or raw text.
2. **Domain services:** ClientDiscovery, ChangelistService, FileService, ShelveService, SubmitService, DepotBrowserService.
3. **SCM adapter:** maps domain state to resource groups and commands.
4. **UI extras:** changelist description editor, status bar. The depot browser tree view belongs to the immediate follow-up after v1.

### 4.4 Discovery and configuration

Activation:

- `workspaceContains` is a weak signal for Perforce. Prefer startup activation from each Explorer folder on the remote Linux host.
- Resolve the real filesystem path of each Explorer folder in the remote Linux environment.
- Resolve `P4PORT` from the environment, `p4 set`, or `P4CONFIG` before `p4 login`. Login requires a server address.
- After `P4PORT` is known, connect to the server and establish a ticket with `p4 login` before any client listing or other commands. If the ticket is missing or expired, show a clear error path.
- After the ticket is valid, identify the user, then run `p4 clients -u <user>` and match Root, Host, AltRoots, and the client view to those Explorer paths. Run this discovery on the remote Linux host where `p4` and the client root exist.
- With the matched client name, run `p4 -c <client> info` for server address, user, and client root, and `p4 client -o <client>` for Root, AltRoots, Host, and View.
- `p4 stat` is not a Perforce command. File metadata uses `p4 fstat`. Client connection info uses `p4 info` and `p4 client -o`.
- If discovery cannot list clients, fall back to `P4CONFIG`, `p4 set`, then extension settings (`p4` path, port, user, client).
- One Perforce provider per Perforce client. Each client gets its own provider. A single Explorer root mapped to one client uses that client's provider. If an Explorer root maps to multiple clients, show each client's provider separately.
- Multiple clients mapped to different folders can live under the same Explorer root. Each client's provider covers only its own mapped folder path. Files under the shared Explorer root that belong to one client's mapping are handled by that client's provider.
- Files outside any client's mapping are not shown by any Perforce provider.
- If the same file path could map to two clients, that overlapping client view is unsupported in version one. The extension assumes client mappings do not overlap on the same path.

Settings (minimal):

- Path to `p4`
- Auto-refresh
- Remembered auto-open-on-save choice, with a way to change it later
- Auto-open on create / delete
- Confirm revert / submit

### 4.5 Refresh and performance

Even an individual client can have a large tree. v1 should:

- Query opened files and pending changelists (`p4 opened`, `p4 changes -s pending -c CLIENT`).
- Query Untracked with folder-scoped `p4 status -a` or `p4 reconcile -n -a` under the open Explorer folders. Honor `P4IGNORE` and `.p4ignore`. Do not scan the whole workspace, and do not list every unopened depot file.
- Populate changelist groups from opened and pending-changelist files. Populate the Untracked group from those folder-scoped untracked files.
- Avoid full-client scans on every keystroke.
- Cache have-revision content for quick diff, keyed by depot path + revision.
- Debounce watcher-driven refresh.

### 4.6 Safety

- Confirm revert, shelve-delete, and submit.
- Show the changelist number and file count in the submit confirmation.
- Treat submit as a user action only. No background submit.
- Obtain a ticket with `p4 login` before any client listing or commands. If the ticket is missing or expired, show a clear error path, prompt ticket login, then retry the original action once. Version one does not use SSO.

### 4.7 Suggested build order

1. Server connect, `p4 login`, then `p4 clients` discovery, `p4` runner, output log, status bar.
2. SCM provider: default and numbered pending changelists, opened files, Untracked group, click-to-diff, quick diff, create-changelist button, right-click context menus.
3. Explorer add and edit, plus revert / move between changelists, edit description.
4. Submit default and numbered changelists.
5. Shelve, unshelve, shelved diffs.
6. Path-scoped sync, ticket login, unresolved-file surfacing with accept yours, accept theirs, and accept merge.
7. Settings, empty states, multi-root, private Linux VSIX for remote-host rollout, then Open VSX when stable.

Each v1 step should be usable on its own against a real client. After that first ship, the immediate follow-up is the read-only depot browser and submitted changelist inspect.

### 4.8 Reference implementations to study

Read these before building the new extension. Use them as pattern references.

- **Primary:** official VS Code Git extension source, `microsoft/vscode`, `extensions/git`. This is the Source Control API reference: resource groups, input box, quick diff, menus, and refresh.
- **Secondary:** well-regarded open-source Perforce VS Code extensions, for changelist handling and `p4` CLI integration. Start with vscode-perforce by sokhuong.
- **Additional secondary:** `mjcrouch/vscode-perforce` (maintained fork of the original `stef-levesque/vscode-perforce`) for SCM changelist groups, shelve, submit, and `p4` process wiring. P4 Workbench is a newer SCM-oriented Perforce extension and a useful extra read for shelf review and changelist diffs.

---

## 5. Decisions and open questions for Alvaro

Decisions 1 through 23 are locked. No open questions remain.

1. **Build vs adopt. Decided.** Build a new extension from scratch, at least for now. Do not fork or wrap an existing Perforce extension.

2. **Explorer add and edit. Decided.** Perforce add and edit operations are available from the Explorer file context menu, and remain available from the Source Control panel. Version one also puts the other file-level Perforce actions on the Explorer right-click menu: move to changelist, and the other Perforce actions that apply to that file, matching the Source Control file menu. Explorer uses Explorer context and a Perforce submenu, not `scmResourceState`. Menus filter by file state: add and edit appear only for files in the appropriate state, submit only for opened files, and resolve only for unresolved files. Read-only unopened files get an explicit Edit or Open for Edit action.

3. **Source Control file list. Decided.** The Perforce Source Control view displays only files that are checked out or belong to a pending changelist. Unmodified and unopened files stay out of that view. The Untracked group is the explicit exception: it lists files present on disk under the open Explorer folders that are not in the depot, scoped to those folders only, via folder-scoped `p4 status -a` or `p4 reconcile -n -a`, honoring `P4IGNORE` and `.p4ignore`.

4. **Client prerequisite. Decided.** Perforce client and workspace setup is based on the folders available in the Cursor / VS Code Explorer. The client root and workspace mapping align with the Explorer folder structure. v1 does not require a separate manual Perforce workspace configuration in P4V or `p4 client`. Connection details for that client are discovered as in decision 6. A full workspace-management UI stays out of v1.

5. **v1 audience. Decided.** Version one is for individual users specifically, not a team workflow. Each user works with their own Perforce client and changelists independently. It is not a full studio workflow with Unreal, large binaries, exclusive checkout, or strict triggers. Binary-heavy and studio-specific concerns can be revisited later if needed.

6. **Connection auto-discovery. Decided.** v1 resolves `P4PORT` from the environment, `p4 set`, or `P4CONFIG` before `p4 login`. Login requires a server address. Then it establishes the ticket, lists clients with `p4 clients -u <user>`, matches Root, Host, AltRoots, and the client view to Explorer paths, then reads the chosen client's details with `p4 -c <client> info` and `p4 client -o <client>` to obtain server address, user, client root, and depot view. `p4 stat` is not a Perforce command, so the plan keeps Alvaro’s intent and uses those real commands. `p4 fstat` remains the file-status command.

7. **Default and numbered changelists. Decided.** Version one supports both the default changelist and numbered (custom) changelists. This does not decide where new opens go.

8. **Create changelist button. Decided.** The Source Control panel includes a button to create a new changelist.

9. **Source Control context menu. Decided.** Version one uses Git-style right-click context menus in the Source Control view. Right-clicking files or changelists offers the relevant Perforce actions, including add, edit, move to changelist, shelve, submit, create new changelist, and similar functions, mirroring how Git exposes stage, commit, stash, and sync via right-click. Menus filter by file state: add and edit appear only for files in the appropriate state, submit only for opened files, and resolve only for unresolved files. Explorer add and edit remain available as decided in item 2. Explorer menus use Explorer context and a Perforce submenu, not `scmResourceState`.

10. **Where new opens go. Decided.** When a user right-clicks a file to open or add it in Perforce, show a changelist chooser with the default pending changelist, each available pending numbered changelist, and a **+ new changelist** option to create one on the spot. The chosen changelist is where the file is opened.

11. **Depot browser timing. Decided.** Version one ships the changelist happy path first. The read-only depot browser comes right after as an immediate follow-up, not in the first ship. The later dedicated sidebar depot tree stays a separate later task.

12. **Auto-open on save. Decided.** Prompt the first time a mapped file is saved, asking whether to open it in Perforce automatically, and remember the user's choice afterward. The prompt states which changelist the file will land in, default or a specific numbered one, before the user confirms. Read-only files that are not opened do not trigger the auto-open prompt, because they cannot be saved as edits. Those files get an explicit Edit or Open for Edit action.

13. **Multi-root and multiple clients. Decided.** Version one uses one Perforce provider per Perforce client. Each client gets its own provider, keeping files and changelists separate. A single Explorer root mapped to one client uses that client's provider. If an Explorer root maps to multiple clients, show each client's provider separately. Multiple Perforce clients, each mapped to a different folder, can live under the same Explorer root. Each client's provider covers only its own mapped folder path. Files under the shared Explorer root that belong to one client's mapping are handled by that client's provider. Files outside any client's mapping are not shown by any Perforce provider. If the same file path could map to two clients, that overlapping client view is unsupported in version one. The extension assumes client mappings do not overlap on the same path.

14. **Auth. Decided.** Version one uses ticket login only, not single sign-on. Resolve `P4PORT` from the environment, `p4 set`, or `P4CONFIG` before `p4 login`. Login requires a server address. Then obtain a ticket via `p4 login` before any client listing or commands. If the ticket is missing or expired, show a clear error path. SSO can be considered as a later addition.

15. **Resolve in v1. Decided.** Keep the simple resolve path for version one. List unresolved files and offer accept yours, accept theirs, or accept merge. Submit stays blocked while files remain unresolved. A full merge editor is not required for version one and can be added later.

16. **Sync scope. Decided.** Limit sync to only the folders open in Cursor. Be very specific about which files get synced. Always pass an explicit path: the selected or open folders or files. Never a bare sync of the whole client. The sync-to-latest action from the Source Control title menu operates on the selected or open folders and files only.

17. **Platforms. Decided.** Version one targets Linux only. Windows and macOS support can be added later.

18. **Remote Linux runtime. Decided.** Alvaro develops with Cursor on Windows and connects by SSH remote to a Linux machine where the Perforce client and workspace live. The extension runs on the remote Linux side, where the `p4` CLI and client root exist, not on the local Windows machine. Explorer folders, client auto-discovery (`p4 clients`, `p4 info`, `p4 client`), and all `p4` commands execute in the remote Linux environment. The VSIX or extension installs on the remote. The Linux-only platform decision aligns with this because the actual work happens on Linux.

19. **Distribution. Decided.** Ship both: a private VSIX for immediate internal rollout on the remote Linux host, and publishing to Open VSX when the extension is stable enough for others.

20. **Coexistence with Git. Decided.** Show both providers. The Git Source Control provider and the Perforce provider can coexist on the same folder, each showing its own files and changelists independently.

21. **Untracked group. Decided.** Version one includes an Untracked section in the Source Control panel, similar to Git’s Untracked group. Query it with folder-scoped `p4 status -a` or `p4 reconcile -n -a`. Honor `P4IGNORE` and `.p4ignore`. These are files present on disk under the open Explorer folders that are not in the depot, scoped to those folders only. Untracked must not list the whole workspace, and must not list every unopened depot file. The Untracked section appears alongside the default and numbered pending changelist groups. Decision 3 stays in force for changelist groups. The Untracked group is the explicit exception.

22. **Cursor-specific extras. Decided.** Skip Agent and Composer awareness for version one. The extension works as a normal source control provider. Agent and Composer integration is deferred until there is demand.

23. **Success check. Decided.** Use Alvaro's actual day-to-day Perforce server and client for demos and testing. That is the real target environment.

---

## 6. Version one testing approach

Test-driven development is the required workflow for version one. For each behavior, write the failing test first, then implement the minimal code to pass it, then refactor.

Version one testing covers the decided changelist happy path: simple resolve with accept yours, accept theirs, and accept merge, ticket auth before client listing, one provider per Perforce client, path-scoped sync, folder-scoped Untracked, and the auto-open prompt that names the target changelist. Run tests on the remote Linux host. Use Alvaro's actual day-to-day Perforce server and client for demos and testing. A VSIX install path remains the way to load early builds on that remote Linux Cursor environment.

### 6.1 Unit tests

Write these tests before the parsing and command-construction code.

- Parse `p4` CLI output, especially `p4 -ztag` records, changelist specs, and error output.
- Construct `p4` commands for the v1 happy path.
- Cover malformed records, empty results, and server error text.
- Never log tickets or passwords. Assert that command logs and error surfaces omit those values.

### 6.2 Integration tests

Write each test before the feature code. Run on the remote Linux host against a local Perforce server, for example `p4d` in a temp directory. Discovery and `p4` commands execute in that remote Linux environment.

- Resolve `P4PORT` from the environment, `p4 set`, or `P4CONFIG`, obtain a ticket with `p4 login`, then discover a client by matching Root, Host, AltRoots, and the client view, then read connection info with `p4 info` and `p4 client -o`.
- Create and edit changelists, including moving files between the default changelist and numbered changelists. Opening a file uses the changelist chosen in the chooser.
- Shelve, unshelve, and submit.
- Ticket login with `p4 login` after `P4PORT` is known and before client listing. Missing or expired tickets take the clear error path.
- Simple resolve: list unresolved files, accept yours, accept theirs, or accept merge, and keep submit blocked while files remain unresolved.
- Sync that always passes an explicit path for the selected or specific files and open folders, and leaves the rest of the client unchanged.
- Untracked uses folder-scoped `p4 status -a` or `p4 reconcile -n -a`, honors `P4IGNORE` and `.p4ignore`, and does not list unopened depot files.

### 6.3 Manual Cursor scenario checks

Use a VSIX install on the remote Linux host. Cursor on Windows connects by SSH remote for UI flows:

- Right-click context menus on Explorer and Source Control files and changelists, filtered by file state.
- Explorer right-click uses a Perforce submenu, not `scmResourceState`. Add and edit appear only for files in the appropriate state. Submit only for opened files. Resolve only for unresolved files. Read-only unopened files offer Edit or Open for Edit.
- Auto-open prompt on first save names the target changelist, then the remembered choice on later saves. Read-only unopened files do not trigger the prompt and use Edit or Open for Edit instead.
- Changelist chooser after add or edit from Explorer or Source Control: default, each numbered pending changelist, and + new changelist. The file opens into the chosen changelist.
- Create-changelist button, Source Control changelist groups showing opened files, and an Untracked group scoped to the open Explorer folders.
- One provider per Perforce client. A single Explorer root mapped to one client uses that client's provider. If an Explorer root maps to multiple clients, each client's provider appears separately and covers only its own mapped folder path. Files outside any client's mapping stay hidden. Overlapping client mappings on the same path are unsupported.
- Submit blocked while unresolved files remain. Resolve offers accept yours, accept theirs, and accept merge.

---

## 7. End-to-end workflow

Discovery order: resolve `P4PORT` from the environment, `p4 set`, or `P4CONFIG`, then log in, then list clients with `p4 clients -u <user>` matching Root, Host, AltRoots, and the client view, then read the chosen client's details with `p4 -c <client> info` and `p4 client -o <client>`. `p4 stat` is not a Perforce command and is not part of this flow. File status uses `p4 fstat`. Untracked uses folder-scoped `p4 status -a` or `p4 reconcile -n -a`. This flow runs on the remote Linux host. Cursor on Windows reaches it by SSH remote.

```mermaid
flowchart TD
  A[Explorer folders open in Cursor] --> B[Resolve P4PORT from environment, p4 set, or P4CONFIG]
  B --> C{Ticket valid?}
  C -->|No| D["Ticket login: p4 login"]
  D --> E{Ticket obtained?}
  E -->|No| F[Clear error: ticket missing or expired]
  E -->|Yes| G[Read user and real filesystem paths]
  C -->|Yes| G
  G --> H["p4 clients -u user"]
  H --> I{Root, Host, AltRoots, and view match?}
  I -->|No| J[Empty state: no matching client]
  I -->|Yes| K["p4 -c client info and p4 client -o client"]
  K --> L[One Source Control provider per Perforce client]
  L --> M[Each provider covers only its mapped folder path]
  M --> M2[Hide files outside any client mapping]
  M2 --> N[Panel: default changelist, numbered changelists, and folder-scoped Untracked]
  N --> O[Source Control uses scmResourceState]
  O --> O2[Explorer uses a Perforce submenu]
  O2 --> P{Open or add a file?}
  P -->|Yes| Q[Changelist chooser: default, each numbered, + new changelist]
  P -->|No| R[First save of a writable mapped unopened file]
  N --> R2[Read-only unopened file]
  R2 --> R3[Edit or Open for Edit]
  Q --> N
  R --> S[Prompt names the target changelist]
  S --> T[Remember the user's choice]
  T --> N
  N --> U{Unresolved files?}
  U -->|Yes| V[Simple resolve: accept yours, accept theirs, or accept merge]
  V --> W[Submit stays blocked while unresolved]
  W --> U
  U -->|No| X[Submit default or numbered changelist]
  N --> Y[Sync with explicit path: selected or open folders or files]
```

---

## 8. Source Control panel mockup

Modeled on the VS Code Git Source Control sidebar. Same layout and information density: title bar, description input, grouped file lists, status letters, counts, and a right-click menu.

```
PERFORCE: client-name                                           [+] [sync] [...]
┌─────────────────────────────────────────────────────────────────────┐
│ Description (Ctrl+Enter to submit on default)                       │
└─────────────────────────────────────────────────────────────────────┘

v Default                                                         2
    M  src/app.ts
    A  README.md

v 1842  Fix login                                                 3
    M  src/auth.ts
    D  src/old-login.ts
    !  src/session.ts

v 1842  Shelved                                                   1
    M  src/auth.ts

v Untracked                                                       1
    U  notes/todo.txt

  [Right-click unresolved src/session.ts]
  ┌──────────────────────────┐
  │ Open Changes             │
  │ Move to Changelist...    │
  │ Shelve                   │
  │ Submit                   │
  │ Revert                   │
  │ Accept Yours             │
  │ Accept Theirs            │
  │ Accept Merge             │
  └──────────────────────────┘

  [Right-click untracked notes/todo.txt]
  ┌──────────────────────────┐
  │ Add                      │
  └──────────────────────────┘

  [Changelist chooser after Add or Edit]
  ┌──────────────────────────┐
  │ default                  │
  │ 1842  Fix login          │
  │ + new changelist         │
  └──────────────────────────┘

  [Auto-open prompt]
  Open src/new.ts in Perforce automatically?
  It will land in: default
  [Yes]  [No]

  [Right-click read-only unopened src/locked.h in Explorer]
  ┌──────────────────────────┐
  │ Perforce                 │
  │   Open for Edit          │
  └──────────────────────────┘

PERFORCE: other-client                                          [+] [sync] [...]
v Default                                                         0

EXPLORER
v workspace
    src/
      app.ts
      auth.ts     [Perforce submenu: Move to Changelist..., Shelve, Submit, Revert]
      session.ts  [Perforce submenu: Accept Yours, Accept Theirs, Accept Merge]
      locked.h    [Perforce submenu: Open for Edit]
    README.md
    notes/todo.txt [Perforce submenu: Add]
```

- Provider header: one Source Control header per Perforce client.
- Title bar: create changelist, path-scoped sync, and overflow actions.
- Input box: default changelist description, submit with Ctrl+Enter / Cmd+Enter.
- Groups: default pending changelist, numbered pending changelists, shelved files, and Untracked scoped to the open Explorer folders.
- Rows: status letter, path, unresolved marker. Changelist groups show opened or pending-changelist files. Untracked shows files not in the depot from folder-scoped `p4 status -a` or `p4 reconcile -n -a`.
- Changelist chooser: default, each numbered pending changelist, and + new changelist.
- Auto-open prompt names the target changelist before confirmation.
- Source Control right-click uses `scmResourceState`. Explorer right-click uses a Perforce submenu filtered by file state.

---

## Review checklist

- Happy path covers view, changelists, edit, shelve, submit.
- Version one supports both the default changelist and numbered changelists.
- The Source Control panel includes a button to create a new changelist.
- Source Control right-click menus offer Perforce actions on files and changelists, matching Git’s context-menu pattern.
- Right-click add or edit shows a changelist chooser: default, each pending numbered changelist, and + new changelist. The file opens into the chosen changelist.
- Source Control changelist groups list checked-out files and pending-changelist files. The Untracked group is the explicit exception for files not in the depot under the open Explorer folders, queried with folder-scoped `p4 status -a` or `p4 reconcile -n -a` and honoring `P4IGNORE` / `.p4ignore`.
- Add, edit, move to changelist, and other file-level Perforce actions are available from the Explorer file context menu as well as Source Control, filtered by file state. Explorer uses a Perforce submenu, not `scmResourceState`.
- Git mapping is explicit: changelists as staging, shelve as stash, depot browser as branches.
- Version one ships the changelist happy path first. The read-only depot browser is the immediate follow-up, not a v1 deliverable.
- The first save of a writable mapped file prompts for auto-open, names the target changelist, and remembers the choice. Read-only unopened files do not trigger that prompt and use Edit or Open for Edit instead.
- v1 uses one Perforce provider per Perforce client. A single Explorer root mapped to one client uses that client's provider. If an Explorer root maps to multiple clients, each client's provider is shown separately and covers only its own mapped folder path. Files outside any client's mapping are not shown by any Perforce provider. Overlapping client mappings on the same path are unsupported in version one.
- A menu at the top of the Perforce Source Control panel to select or switch between different Perforce clients is out of v1 and tracked as a separate later task.
- Version one uses ticket login only. Resolve `P4PORT` before `p4 login`. Obtain a ticket with `p4 login` before any client listing or commands. Missing or expired tickets take a clear error path. SSO is a later addition.
- Version one lists unresolved files and offers accept yours, accept theirs, or accept merge. Submit stays blocked while files remain unresolved. A full merge editor can be added later.
- Sync always passes an explicit path for the selected or open folders or files. Never a bare sync of the whole client.
- Version one targets Linux only. Windows and macOS support can be added later.
- The extension runs on the remote Linux host. Cursor on Windows connects by SSH remote. The VSIX installs on the remote.
- Version one ships a private VSIX for internal rollout on the remote Linux host, then publishes to Open VSX when stable enough for others.
- When a folder is both a Git repo and a Perforce client, both providers are shown. Each shows its own files and changelists independently.
- Client root and workspace mapping follow the Explorer folder structure.
- v1 resolves `P4PORT`, then logs in, then lists clients with `p4 clients`, matching Root, Host, AltRoots, and the client view, then reads the chosen client's details with `p4 info` and `p4 client -o`.
- v1 audience is individual users, each with their own Perforce client and changelists.
- Streams, full workspace-management UI, labels, and other power-user features are deferred.
- Technical path is a new Cursor extension on the SCM API, with `p4` CLI behind a replaceable client.
- Reference implementations to study are listed in section 4.8.
- Version one uses test-driven development: write the failing test first, then the minimal code, then refactor. Section 6 covers unit tests, local-server integration, and Cursor manual scenarios.
- Section 7 shows the end-to-end workflow. Section 8 shows the Source Control panel mockup.
- Version one works as a normal source control provider. Agent and Composer integration is deferred until there is demand.
- Demos and testing use Alvaro's actual day-to-day Perforce server and client.
- Twenty-three decisions are recorded (build from scratch, Explorer add/edit and Explorer file actions, opened files only with Untracked as the exception, Explorer-based client root, individual-user audience, connection auto-discovery, default and numbered changelists, create-changelist button, Source Control context menu, changelist chooser for new opens, depot browser after v1, auto-open on save, one provider per Perforce client, ticket login only, simple resolve path, folder-scoped sync, Linux only, remote Linux runtime, private VSIX then Open VSX, Git and Perforce coexistence, Untracked group, no Agent or Composer awareness in v1, Alvaro's day-to-day server and client). No questions remain open for Alvaro.
