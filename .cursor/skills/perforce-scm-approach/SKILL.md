---
name: perforce-scm-approach
description: Explain the Perforce SCM extension approach: CLI, providers, refresh, file commands, and logging. Use when asked how the extension works.
---

# Approach

## Runtime

The extension runs on the remote Linux host beside the official `p4` CLI. It does not use a native Perforce API. `src/p4/p4Cli.ts` spawns `p4`, optionally with `-c <client>`, and returns stdout, stderr, and the exit code.

Structured reads use `-ztag`. Specs such as `p4 change -i` go on stdin. File lists go through `fileCommand` in `src/p4/p4Args.ts`: `p4 -x - <verb>` with one path per stdin line.

## Connect and refresh

`refresh` in `src/extension.ts` goes through `CoalescedRefresh`, then `refreshNow`:

1. Resolve real Explorer folder paths. File commands, session lookup, diffs, and auto-open also resolve a selected symlink path to that real path before matching the client or calling `p4`. Explorer menus and decorations also list the visible workspace path.
2. Resolve `P4PORT`, then trust, then ticket login.
3. Discover clients and assign one provider per client. Discovery reads each listed client's spec with `p4 client -o` and keeps Root, Host, AltRoots, and View. If discovery fails, refresh falls back to `P4CLIENT` from the environment, then `p4 set`, then `P4CONFIG`, then `perforce.client`, and keeps Root, Host, AltRoots, and View.
4. Load each assigned client workspace. Refresh also runs `p4 client -o` again for each assigned client; that second read is not used to rebuild the View mapping.
5. Apply changelist groups and file decorations.

Workspace load in `src/services/workspaceService.ts` runs opened, pending changes, folder `status`, and shelved changes together. Paths that are not already local are mapped with one `p4 -ztag -x - where`. Untracked is folder-scoped `p4 status -a -e`. Dirty means a depot file with local edits and no checkout; those rows sit in the Untracked group.

The current checkout reads the client View and can edit View lines from the Client Map tree. Save reads the form spec with `p4 client -o`, rewrites only View, and writes it with `p4 client -i`. `client -i` is queued as a write. `client -o` stays a read. If discovery fails, the same `P4CLIENT` fallback keeps Root, Host, AltRoots, and View.

## Source Control shape

One `vscode.scm` provider per Perforce client, id `perforce`, label `Perforce: <client>`. Default, numbered changelists, shelves, and Untracked are groups inside that provider. Group labels are `Default`, `1842  Fix login`, `1842  Shelved`, and `Untracked`. VS Code puts the file count at the end of the group line. The single input box submits the default changelist. Numbered descriptions open in a text editor and save with Save Description, so multiline text stays intact. Empty groups are matched to the client that owns that group object.

Overlapping client mappings are refused. Files outside every mapping are not shown. Client View matching is described in the client-view skill.

## Commands and writes

Add, edit, and delete first classify each selected file with batched `p4 fstat`, then open the files with `p4 -x`. Revert, reopen, shelve, resolve, and sync also pass paths on stdin when there is a file list.

Reads may run at the same time. Writes listed in `src/p4/writeQueue.ts` run one at a time per client. Each spawn records its pid, logs `> pid <n>`, and drops the pid on exit. `deactivate` kills tracked processes.

Hung metadata commands time out after 15 seconds. Long commands such as `status`, `sync`, `submit`, and `print` use a 10 minute idle timeout that resets while `p4` is still writing output. A timed-out process gets `SIGTERM`, then `SIGKILL` if it stays alive. A timed-out write keeps the client write queue until that process exits. If `p4 status` or `p4 sync` hits the server maxresults limit, the folder is split into immediate children and retried.

## Logging and secrets

Every command is written to the Perforce Output channel as `> p4 ...`. Stdin is not logged, so a login password does not appear. Failed stderr is redacted for password, ticket, and 32-character hex tokens.

The Depot Browser sidebar (`perforce.depotBrowser`) is a separate explorer-style tree of the server depot. Roots come from `p4 -ztag depots`. Expanding a folder runs `p4 -ztag dirs <path>/*` and `p4 -ztag files <path>/*` for that level only. Sync uses explicit depot paths through `buildSyncArgs` / `sync`. Add to map and remove from map reuse Client Map `saveClientView`. File history runs `p4 -ztag filelog` on file nodes only.

## Out of scope unless the plan changes

Streams, SSO, client switcher, Explorer Client Map menus, merge/integrate/copy/branch from the depot tree, and publishing to Open VSX.
