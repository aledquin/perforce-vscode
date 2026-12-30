# Depot browser test plan

This document is the test suite for the dedicated Perforce depot sidebar tree. Task 1 is this plan only. Task 2 implements against it on a new branch from current `main`.

Trust current code over skills. The Client Map sidebar (`perforce.clientMap`) already ships. The depot browser is a **separate** explorer-style tree of the **server depot**, not the client View editor.

`npm test` compiles `src/**/*.ts` then runs `node --test out/test/*.test.js`. There is no extension host and no coverage tool. Tests that import `vscode` will not run in this suite, so Task 2 must keep fetch, parse, and command-prep logic in vscode-free modules the way Client Map keeps `treeModel.ts` out of `clientMapTree.ts`.

## Settled product (what tests lock)

- Sidebar tree view, explorer-style, server-side depot tree. Not Client Map.
- Root: `p4 -ztag depots`. Every depot is a top-level expandable folder. The label is the depot name the server returned, unchanged.
- Lazy loading: everything starts collapsed. No children until expand. Expand of one directory runs `p4 -ztag dirs` and `p4 -ztag files` for **that exact level only**. Never recursive `...`. Never preload siblings or descendants.
- Right-click on any depot, directory, or file: **Sync**, **Add to map view**, **Remove from map view**.
- **File history** only on file nodes, via `p4 -ztag filelog`. Directory and depot nodes must not get that menu or that `p4` call.
- Not in this build: merge, integrate, copy file, branch file.

## Command IDs, view IDs, context values

Task 2 must use these strings so the package.json tests pass. Do not reuse Client Map IDs.

| Kind | ID | Title / name |
| --- | --- | --- |
| Activity-bar container | `perforceDepotBrowser` | Depot |
| Tree view | `perforce.depotBrowser` | Depot |
| Command | `perforce.depotBrowser.sync` | Sync |
| Command | `perforce.depotBrowser.addToMap` | Add to map view |
| Command | `perforce.depotBrowser.removeFromMap` | Remove from map view |
| Command | `perforce.depotBrowser.fileHistory` | File history |

`viewItem` / `contextValue` values:

| Node | `contextValue` |
| --- | --- |
| Depot root folder | `perforce.depotBrowser.depot` |
| Subdirectory | `perforce.depotBrowser.directory` |
| File | `perforce.depotBrowser.file` |

Existing IDs that must keep working and stay distinct: `perforce.clientMap`, `perforce.sync` (SCM “Sync Open Folders”), `perforce.clientMap.addDirectory`, `perforce.clientMap.addFile`, `perforce.clientMap.remove`.

## `p4` argv the unit tests assert

Structured reads in this extension use `-ztag`. Sync already requires an explicit path (`buildSyncArgs` in `src/services/syncService.ts`). Depot-browser sync must reuse that rule with depot syntax.

| Action | Expected argv (after optional `-c <client>`) | Notes |
| --- | --- | --- |
| Load tree root | `-ztag depots` | No `dirs`, no `files` |
| Expand `//depot` | `-ztag dirs //depot/*` and `-ztag files //depot/*` | One-level glob. Not `//depot/...` |
| Expand `//depot/app` | `-ztag dirs //depot/app/*` and `-ztag files //depot/app/*` | Same level only |
| File history | `-ztag filelog //depot/app/readme.md` | File nodes only |
| Sync a depot or directory | `sync` with explicit `//depot/app/...` (or `-x - sync` plus that path on stdin) | Never a bare `sync` |
| Sync a file | `sync` with explicit `//depot/app/readme.md` | Never a folder wildcard |

Do not invent live Helix output. Parser tests use **unit fixtures** labeled in the test source as such. Suggested fixture keys (not claimed to be a live dump):

- `p4 -ztag depots`: `... name <depotName>`
- `p4 -ztag dirs`: `... dir //depot/app`
- `p4 -ztag files`: `... depotFile //depot/app/readme.md`
- `p4 -ztag filelog`: records keyed by `depotFile` / `rev` / `change` / `user` / `desc`, parsed through existing `parseZtagRecords` when possible

## Files Task 2 should add (tests only until implementation exists)

| File | Role |
| --- | --- |
| `src/test/depotBrowser.test.ts` | Parsers, lazy fetch, empty/permission/missing-CLI, sync paths, map add/remove argv, filelog argv |
| `src/test/depotBrowserMenus.test.ts` | `package.json` view, commands, `view/item/context` `when` clauses, absence of merge/integrate/copy/branch |

Pattern to copy: `RecordingP4` / `ScriptedP4` in `src/test/clientMap.test.ts` and `src/test/connect.test.ts`; menu reads in `src/test/scmMenus.test.ts`. Fake `p4` output in those files is already unit-shaped, not live.

Until vscode-free modules exist, these tests fail to compile or fail to import. That is expected TDD. Do not skip them.

Suggested vscode-free owners Task 2 should introduce (names are guidance; tests import the public functions):

- parse `p4 -ztag depots` / `dirs` / `files` / `filelog`
- `loadDepotRoots(p4)` / `loadDepotChildren(p4, depotPath)` that record calls
- node descriptors: `{ kind, depotPath, label, collapsible: "collapsed" \| "none", contextValue }`
- `syncDepotNode(p4, node)` using `buildSyncArgs` / existing sync helpers
- add/remove map using existing `addDirectoryMapping` / `addFileMapping` / `removeMapping` and `saveClientView`

## Unit tests (`npm test`)

Each name below is the `it(...)` string. Assert the listed behavior. Group with `describe` as shown.

### 1. Lazy loading

**File:** `src/test/depotBrowser.test.ts`  
**Describe:** `depot browser lazy loading`

| Test name | Asserts |
| --- | --- |
| `starts every depot and directory collapsed` | Root depot nodes and directory children have `collapsible: "collapsed"` (or the TreeItem equivalent of `Collapsed`). File nodes are `none`. No node is expanded by default. |
| `fetches no dirs or files until a node is expanded` | After `loadDepotRoots`, `RecordingP4.calls` is exactly `["-ztag", "depots"]` (order-insensitive extra flags only if documented). Args must not include `dirs` or `files`. |
| `does not preload sibling depots or grandchild paths` | Fixture has depots `alpha` and `beta`, and `//alpha/app/lib`. Expanding `//alpha` calls `dirs`/`files` with `//alpha/*` only. Calls must not include `//beta/*`, `//alpha/app/*`, or any `...` recursive path. |
| `expanding one directory fetches only that level` | Expanding `//alpha/app` calls `-ztag dirs //alpha/app/*` and `-ztag files //alpha/app/*`. It does not call `//alpha/app/lib/*` until that child is expanded. |
| `getTreeItem or node decoration does not spawn p4` | Building tree items / labels for an unexpanded node adds no `p4` calls. Fetch happens only in the children-load path. |

**Kind:** unit (fake `P4Runner`).  
**Live-only remainder:** Cursor tree widget staying collapsed until the user clicks the chevron.

### 2. `p4 depots` root population

**Describe:** `p4 depots root population`

| Test name | Asserts |
| --- | --- |
| `parses depot names from a labeled unit fixture of p4 -ztag depots` | Fixture comment: `Unit fixture, not live p4 output.` Two records `... name depot` and `... name spec`. Parser returns `["depot", "spec"]`. |
| `lists every depot as a top-level expandable folder named exactly as the server gave it` | Root nodes: `kind === "depot"`, labels `"depot"` and `"spec"` with no `//` prefix added or stripped beyond the server `name`, `contextValue === "perforce.depotBrowser.depot"`, `depotPath` `//depot` and `//spec`. |
| `keeps depot order from the server listing` | If the fixture lists `zebra` then `apple`, root labels are `zebra`, `apple`. Do not sort alphabetically unless a later decision says so (this plan: preserve server order). |
| `does not treat Client Map View lines as depot roots` | Loading roots does not read client View and does not create nodes from `//client/...` mapping lines. |

**Kind:** unit.

### 3. `p4 dirs` and `p4 files` per-level fetching

**Describe:** `per-level dirs and files`

| Test name | Asserts |
| --- | --- |
| `expands a depot with one-level dirs and files globs` | Expand `//depot` → args include `-ztag dirs //depot/*` and `-ztag files //depot/*`. Assert neither glob uses `...`. |
| `places directories and files as siblings of that level` | Unit fixture dirs `//depot/app`, `//depot/lib`; files `//depot/readme.md`. Children labels `app`, `lib`, `readme.md`. Directory nodes `kind === "directory"`, file nodes `kind === "file"`. |
| `directory labels are the last path segment, files keep the file name` | `//depot/app` → `app`. `//depot/app/readme.md` → `readme.md`. |
| `never issues a recursive files or dirs query` | Across the expand tests, no call argv contains `/...` or `...` as the path token. |
| `expanding a nested directory uses that directory's path only` | Parent `//depot/app` already loaded. Expand it → `//depot/app/*` only. |

**Kind:** unit. Fixtures labeled unit fixtures.

### 4. Four context menu actions and command IDs

**File:** `src/test/depotBrowserMenus.test.ts` (manifest) plus handler tests in `depotBrowser.test.ts`.

**Describe:** `depot browser commands` / `package.json depot browser menus`

| Test name | Asserts | Kind |
| --- | --- | --- |
| `registers Sync, Add to map view, Remove from map view, and File history command IDs` | `package.json` `contributes.commands` includes exactly `perforce.depotBrowser.sync`, `.addToMap`, `.removeFromMap`, `.fileHistory` with titles `Sync`, `Add to map view`, `Remove from map view`, `File history`. | text-only (manifest) |
| `binds those four commands on view/item/context for the depot browser` | `menus["view/item/context"]` has entries whose `command` is each of the four IDs and whose `when` includes `view == perforce.depotBrowser`. | text-only |
| `shows Sync, Add to map view, and Remove from map view on depot, directory, and file nodes` | Each of those three commands has `when` clauses covering `viewItem == perforce.depotBrowser.depot`, `.directory`, and `.file` (one clause with `\|\|` or three entries). | text-only |
| `syncs a directory through an explicit depot folder path` | Handler/helper given a directory node `//depot/app` calls `p4` with `sync` and `//depot/app/...` (stdin list or argv). `buildSyncArgs` is used or equivalent; empty path throws. | unit |
| `syncs a file through an explicit depot file path` | File node `//depot/app/readme.md` → `sync` that path, not `...`. | unit |
| `add to map view writes a View include for the selected depot path` | Directory → directory include `//depot/app/... //<client>/...` (client-relative path per existing `addDirectoryMapping`). File → file include via `addFileMapping`. Save goes through `saveClientView` so `client -o` then `client -i` stdin contains the new line. Stream clients still refuse, matching `saveClientView`. | unit |
| `remove from map view updates the client View through saveClientView` | Selected mapped path results in `removeMapping` then `p4 client -i`, or a clear `ok: false` reason and **no** `client -i` when the path is not removable. | unit |

**Live-only remainder:** actual right-click menu in Cursor; pickers/confirmations in `src/extension.ts` handlers (same gap as Client Map today).

### 5. File history only for files

**Describe:** `file history`

| Test name | Asserts | Kind |
| --- | --- | --- |
| `shows File history in the manifest only for file viewItems` | Every `perforce.depotBrowser.fileHistory` menu row has `when` that includes `viewItem == perforce.depotBrowser.file` and does **not** enable `.depot` or `.directory`. | text-only |
| `runs p4 -ztag filelog for a file node` | File history helper with `//depot/app/readme.md` calls `-ztag filelog` and that depot file. Parses a labeled unit fixture into entries with revision/change/user/description fields the UI will show. | unit |
| `refuses file history for a directory or depot node without calling p4` | Directory or depot node → helper returns an error/empty result; `RecordingP4.calls` has no `filelog`. | unit |

**Live-only remainder:** how history is presented (output channel, editor, or quick pick) in Cursor.

### 6. Empty depots

**Describe:** `empty depots`

| Test name | Asserts |
| --- | --- |
| `returns an empty root list when p4 depots has no records` | Empty stdout, code 0 → `[]` roots. Does not invent a `depot` folder. Does not call `dirs`/`files`. |
| `expands a depot with no dirs and no files to an empty child list` | `-ztag dirs` and `-ztag files` both empty, code 0 → `[]` children, no throw. Node remains a collapsed-capable folder. |
| `does not treat a depot with only files as empty` | No dirs, one file → one file child. |

**Kind:** unit.

### 7. Permission errors

**Describe:** `permission errors`

Use labeled unit-fixture stderr such as `You don't have permission for operation on file //secret/.` Do not claim that string is live Helix output.

| Test name | Asserts |
| --- | --- |
| `surfaces a failed p4 depots permission error and leaves the root empty` | `code !== 0` on `-ztag depots` → result `ok: false` with the stderr message (trimmed); roots `[]`; no `dirs`/`files`. |
| `surfaces a failed dirs or files permission error for that expand and does not invent children` | Expand `//secret`: dirs and/or files `code !== 0` → children `[]` or a failed expand result carrying stderr; no fake directory names. Does not throw past the helper. |
| `keeps other depots loadable when one expand is denied` | Roots `public` and `secret`. Expand `secret` fails. Expand `public` still fetches `//public/*` and returns fixture children. |

**Kind:** unit.  
**Live-only remainder:** the error toast/output line in Cursor; protections on a real server.

### 8. Missing `p4` CLI

**Describe:** `missing p4 CLI`

Match current wording in `discoverClients` / `p4MissingMessage`: `The p4 CLI was not found on this Linux host.`

| Test name | Asserts |
| --- | --- |
| `maps an ENOENT throw from p4 depots to the missing CLI message` | Fake runner throws `Error` whose `message` includes `ENOENT`. Root load returns `ok: false`, reason `p4-missing` (or equivalent), message exactly that string. |
| `does not call dirs, files, or filelog after the CLI is missing` | After the ENOENT on depots, `RecordingP4.calls` has at most the failed `depots` attempt. |
| `maps ENOENT on first expand the same way` | Roots already in memory (optional) or expand throws ENOENT → same user message, no crash. |

**Kind:** unit (thrown error, not a real missing binary).  
**Live-only remainder:** host without `p4` on `PATH` inside Cursor.

### 9. `package.json` view contribution and menus

**File:** `src/test/depotBrowserMenus.test.ts`  
**Describe:** `package.json depot browser view`

| Test name | Asserts |
| --- | --- |
| `contributes a Depot sidebar view separate from Client Map` | `viewsContainers.activitybar` includes `id: "perforceDepotBrowser"`. `views.perforceDepotBrowser` includes `{ id: "perforce.depotBrowser", name: "Depot" }`. Existing `perforceClientMap` / `perforce.clientMap` entries remain. |
| `does not register the depot tree on the Client Map view id` | No `registerTreeDataProvider("perforce.clientMap"` extra provider). Manifest `view/title` Client Map commands stay `view == perforce.clientMap`. Depot menus use `view == perforce.depotBrowser`. |
| `keeps depot browser item menus off SCM and Explorer unless this plan adds them` | This build: the four actions live under `view/item/context` for `perforce.depotBrowser` only. They are not added to `scm/resourceState/context` or `explorer/context`. |
| `does not hide Client Map title actions` | `perforce.clientMap.refresh`, `.addDirectory`, `.addFile` still listed under `view/title` with `view == perforce.clientMap`. |

**Kind:** text-only (reads `package.json`). After Task 2 lands, a companion text-only check may read `src/extension.ts` for `registerTreeDataProvider("perforce.depotBrowser"` and `registerCommand("perforce.depotBrowser.` — same style as `commandOutput.test.ts`. That check is text-only, not a handler execution.

### 10. No merge / integrate / copy / branch commands

**Describe:** `depot browser non-goals`

| Test name | Asserts |
| --- | --- |
| `does not contribute merge, integrate, copy file, or branch file commands` | `contributes.commands` has no command id matching `/merge|integrate|copyFile|copy\.file|branchFile|branch\.file/i` **added for the depot browser**. Existing `perforce.resolveMerge` (Accept Merge on unresolved SCM files) must remain; the assertion is: no new `perforce.depotBrowser.*` command whose title or id is Merge, Integrate, Copy File, or Branch File. |
| `does not add those actions to depot browser menus` | `view/item/context` rows with `view == perforce.depotBrowser` are only the four allowed commands plus any later refresh/title command explicitly added. None of the forbidden verbs. |
| `sync, map, and filelog helpers never spawn merge, integrate, copy, or branch` | Recording runner during sync / add-to-map / remove-from-map / file history: verbs are only among `depots`, `dirs`, `files`, `filelog`, `sync`, `client`, `where` (if add-to-map reuses `resolveDepotPath`). No `merge`, `integrate`, `copy`, `branch`, `populate`. |

**Kind:** text-only for manifest; unit for argv.

## Live-only Cursor / `p4` checks (not counted by `npm test`)

The current suite never talks to a real Perforce server and never opens a VS Code view. These stay **live-only** after Task 2, the same class of gap as Client Map:

1. Open the Depot activity-bar view in Cursor; confirm it is not the Client Map view.
2. Tree is fully collapsed; expanding a large depot does not hang from a recursive fetch.
3. Right-click a directory: Sync, Add to map view, Remove from map view; no File history; no merge/integrate/copy/branch.
4. Right-click a file: those three plus File history.
5. Sync of a depot path updates the workspace have revision on a real client.
6. Add to map view / Remove from map view round-trip `p4 client -o` / `p4 client -i` on a real spec; Client Map tree refresh shows the new line.
7. File history shows real `p4 filelog` revisions for a depot file.
8. Empty server (`p4 depots` empty) and a depot the user cannot list.
9. Host without `p4` on PATH shows `The p4 CLI was not found on this Linux host.`
10. `perforce.depotBrowser` handlers, pickers, and error toasts in `src/extension.ts` (unexecuted by `npm test`, same as other commands).

Mark a behavior **covered** in `npm test` only when a test calls the vscode-free helper or asserts argv/result. Manifest checks are **text-only**. The ten items above are **live-only**.

## What this suite will still not count (known gaps)

Copied from the tests skill, applied to this feature:

- `src/extension.ts` depot-browser command registrations are not executed.
- The vscode `TreeDataProvider` wrapper is not loaded if it imports `vscode`.
- No test talks to a real `p4` server.
- Fake `-ztag` fixtures are **mock-shaped** until someone compares them to a live `p4 -ztag depots|dirs|files|filelog` run. Do not treat fixture keys as live output.

## Out of scope for these tests

- Client Map View editor behavior except that add/remove-from-map reuse `saveClientView`.
- SCM changelist groups, shelves, resolve.
- Streams, client switcher, Explorer Add to Client Map (still later per the client-map plan).
- The older “read-only depot browser” product row in `docs/perforce-scm-panel-plan.md` (mapped-path inspect, recent submitted changelists, have revision). This build is the dedicated sidebar depot tree only.

## Implementation reminder for Task 2

Do not implement on `cursor/perforce-prep-skills-f368`. Branch from current `main` after PR 21 / Client Map is present. Keep this plan file. Add the two test files first; they should fail until the vscode-free modules and `package.json` contributions exist.
