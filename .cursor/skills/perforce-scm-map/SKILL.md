---
name: perforce-scm-map
description: Locate Perforce SCM extension files by concern. Use when asked where a command, parser, provider, or test lives.
---

# Where everything lives

Repo root is the checkout root. Runtime entry is `src/extension.ts`, compiled to `out/extension.js`.

## Start here

| Question | File |
| --- | --- |
| What does the extension register? | `src/extension.ts` `activate` |
| Which commands and menus exist? | `package.json` `contributes` |
| How does refresh connect and load? | `src/extension.ts` `refreshNow` |
| How is overlapping refresh collapsed? | `src/services/coalescedRefresh.ts` |
| How is the client View read, matched, and edited? | `.cursor/skills/perforce-scm-client-view/SKILL.md` |
| Where is the Client Map tree and View save path? | `src/clientMap/` |
| What is the product plan? | `docs/perforce-scm-panel-plan.md` |
| What is the client-map follow-up plan? | `docs/perforce-client-map-plan.md` |
| What decided work is done or still open? | `docs/perforce-scm-checklist.md` |
| What later surfaces are still separate? | `.cursor/skills/perforce-scm-planning-scope/SKILL.md` |
| How do I run tests or package? | `package.json` scripts, `README.md` |

## Layers

### Discovery

| File | Owns |
| --- | --- |
| `src/discovery/paths.ts` | Path normalize, inside, overlap |
| `src/discovery/realPath.ts` | Resolve a symlink path to the real client path, and name the workspace path VS Code shows |
| `src/discovery/discoverClients.ts` | `p4 clients`, `p4 client -o`, short and fully qualified host match, View enrichment |
| `src/discovery/fallbackClient.ts` | Fallback client from `P4CLIENT`, `p4 set`, `P4CONFIG`, then `perforce.client` |
| `src/discovery/assignProviders.ts` | Explorer folders to one provider per client; apply client View; refuse overlap |
| `src/p4/parseClients.ts` | `-ztag` client records, including `View` and `View0` lines |

### Perforce CLI

| File | Owns |
| --- | --- |
| `src/p4/p4Cli.ts` | Spawn `p4`, timeout, PID map, Output log, secret redaction |
| `src/p4/p4Args.ts` | `p4 -x -` argv plus file list on stdin |
| `src/p4/writeQueue.ts` | Serialize write verbs per client |
| `src/p4/login.ts` | Ticket check and password login |
| `src/p4/resolveP4Port.ts` | `P4PORT` from env, `p4 set`, `P4CONFIG`, setting |
| `src/p4/sessionErrors.ts` | Relogin and trust detection |
| `src/p4/parseClients.ts` | `-ztag` records, including continued description lines |
| `src/p4/parseOpened.ts` | Opened files and pending changelist descriptions |
| `src/p4/parseUntracked.ts` | `p4 status` untracked and dirty files |
| `src/p4/parseShelved.ts` | Shelved files from `describe -S` |
| `src/p4/localPath.ts` | Prefer a real filesystem path over `//client/...` |
| `src/p4/havePrint.ts` | Have-revision print targets |
| `src/p4/haveCache.ts` | Cache have content until refresh |
| `src/p4/requestSize.ts` | Detect maxresults errors and list child paths for a retry |

### Domain services

| File | Owns |
| --- | --- |
| `src/services/workspaceService.ts` | Load opened, pending, status, shelves; map paths with `p4 where` |
| `src/services/fileActions.ts` | Batched `fstat` classification, including client-syntax records; add, edit, delete, revert, reopen |
| `src/services/changelistService.ts` | Submit guards, change specs, created changelist number |
| `src/services/commandTarget.ts` | Which changelist and files a menu click means |
| `src/services/selection.ts` | Collect selected paths from command arguments |
| `src/services/shelveService.ts` | Shelve argv for a numbered changelist |
| `src/services/syncService.ts` | Sync requires explicit paths; splits a folder when the server reports maxresults |
| `src/services/coalescedRefresh.ts` | Collapse overlapping refresh requests into one follow-up run |
| `src/services/resolveService.ts` | Resolve yours, theirs, merge flags |
| `src/services/debounce.ts` | Debounce file-watcher refresh |

### Source Control UI

| File | Owns |
| --- | --- |
| `src/scm/providerRegistry.ts` | One provider per client; changelist groups |
| `src/scm/vscodeScm.ts` | Real `vscode.scm` adapter, diffs, default submit input |
| `src/scm/statusDecoration.ts` | Status letters and colors |
| `src/scm/fileDecorations.ts` | File decoration provider |

### Client Map

| File | Owns |
| --- | --- |
| `src/clientMap/viewLines.ts` | Parse View include, exclude, overlay, quoted, and wildcard lines |
| `src/clientMap/treeModel.ts` | Client Map tree nodes in spec order |
| `src/clientMap/clientMapTree.ts` | Sidebar `TreeDataProvider` |
| `src/clientMap/viewEdits.ts` | Add directory/file lines and remove rules |
| `src/clientMap/depotPath.ts` | `p4 where`, then parent View, then prompt default |
| `src/clientMap/clientSpec.ts` | Form `p4 client -o` View rewrite |
| `src/clientMap/saveClientView.ts` | Overlap check and `p4 client -i` |
| `src/clientMap/chooseClient.ts` | Claiming client, otherwise ask |

### Depot Browser

| File | Owns |
| --- | --- |
| `src/depotBrowser/parseDepot.ts` | Parse `-ztag depots`, `dirs`, `files`, `filelog` |
| `src/depotBrowser/treeModel.ts` | Depot, directory, and file node descriptors |
| `src/depotBrowser/loadDepot.ts` | Lazy `loadDepotRoots` / `loadDepotChildren` |
| `src/depotBrowser/depotActions.ts` | Sync, add/remove map, file history helpers |
| `src/depotBrowser/depotBrowserTree.ts` | Sidebar `TreeDataProvider` wrapper |

### Commands in `src/extension.ts`

Refresh and login live in `refreshNow`. File actions: `openSelected`, `revertSelected`, `moveSelected`. Shelves: `shelveSelected`, `unshelve`, `deleteShelf`. Submit: `submitDefault`, `submitNumbered`. Description: `editDescription` opens a text editor; `saveDescription` writes the spec. Also sync, resolve, open diff, auto-open on save/create/delete. Client Map: refresh, add directory, add file, remove mapping. Depot Browser: sync, add to map, remove from map, file history.

## Tests

All tests are `src/test/*.test.ts`. The tests skill lists what each file covers and how to find gaps the suite does not count.

## Generated and packaged files

- `out/` is compile output. Do not edit it.
- `npm run package` writes `perforce-scm-linux-x64-0.1.0.vsix`.
- `*.vsix` is gitignored.
