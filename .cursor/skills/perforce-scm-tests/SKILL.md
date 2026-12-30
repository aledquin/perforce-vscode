---
name: perforce-scm-tests
description: Explain how Perforce SCM tests run, what they cover, and how to find gaps the suite does not count. Use when asked about tests, coverage, or missing checks.
---

# Tests and coverage

## How tests run

```bash
npm test
```

That compiles `src/**/*.ts` with `tsc`, then runs `node --test out/test/*.test.js`. There is no coverage tool, no `c8`, and no VS Code extension host in this suite. A passing `npm test` means the listed cases passed. It does not mean every line or command ran.

Most tests call parsers and services with a fake `P4Runner`. A few `P4Cli` tests spawn a temporary shell script instead of real `p4`. Menu tests read `package.json`. One output test reads `src/extension.ts` as text.

## What the current suite covers

| Test file | Covers |
| --- | --- |
| `src/test/paths.test.ts` | Path inside and overlap helpers |
| `src/test/parseClients.test.ts` | `p4 clients` ztag parsing for name, Root, Host, and AltRoots |
| `src/test/discoverClients.test.ts` | Client listing and host match |
| `src/test/assignProviders.test.ts` | One provider per client, siblings, overlap refusal |
| `src/test/viewMatch.test.ts` | Parse `View0`, claim a view-mapped subdirectory, skip an Explorer folder outside that include, honor a subdirectory exclude, and treat overlay as include |
| `src/test/clientMap.test.ts` | View parse and tree order, discovery View copy, fallback View, add/remove line edits, spec round-trip, `client -i` stdin, overlap refusal, failed save |
| `src/test/connect.test.ts` | `P4PORT` order, ticket login, secret redaction |
| `src/test/loadAndParse.test.ts` | Ztag records, local paths, workspace load, `p4 where` |
| `src/test/changelistService.test.ts` | Opened/pending parsers, untracked args, submit guards, specs, resolve flags |
| `src/test/providerRegistry.test.ts` | One provider per client, group reuse, overlap |
| `src/test/changelistDescription.test.ts` | Group labels, one provider, Untracked last, full pending descriptions |
| `src/test/statusDecoration.test.ts` | Status letters |
| `src/test/scmMenus.test.ts` | Inline icons and shelf menu guards |
| `src/test/dirtyUntracked.test.ts` | Dirty files in Untracked, dirty menus |
| `src/test/addUntracked.test.ts` | Single-file `fstat` classification |
| `src/test/reviewFixes.test.ts` | `p4 set` port, command targeting, sync roots, failed `fstat` |
| `src/test/commandArgs.test.ts` | Multi-select paths and shelve argv |
| `src/test/openChanges.test.ts` | Open Changes arguments and have print targets |
| `src/test/commandOutput.test.ts` | Output lines, stdin password omitted, redaction |
| `src/test/batchP4.test.ts` | `p4 -x`, concurrent reads, write order, PID tracking |
| `src/test/v1Gaps.test.ts` | Settings port, changelist number, selection, trust errors, shelves, write queue, have cache |
| `src/test/gapFixes.test.ts` | Client-syntax batched `fstat`, Open for Delete menus, multi-client group ownership, multiline descriptions, timeout write order, stdin close |
| `src/test/symlinkPath.test.ts` | Symlink workspace paths resolve to the real client path, including a missing file and opened-changelist lookup |
| `src/test/timeoutAndMaxresults.test.ts` | Long status/sync timeouts, SIGKILL after hang, maxresults folder split, coalesced refresh |
| `src/test/depotBrowser.test.ts` | Depot lazy fetch, parsers, empty/permission/missing CLI, sync paths, map add/remove, filelog |
| `src/test/depotBrowserMenus.test.ts` | Depot view ids, context menus, file-history-only-on-files, no merge/integrate/copy/branch |
| `src/test/remainingV1.test.ts` | Default group menus, depot-file Explorer menus, host match, client fallback, flat and depot sync split, refresh after failure |

## How to find gaps the suite does not count

Do this from the current checkout. Do not treat the passing test count as coverage.

1. List behaviors, not files. Start from `package.json` commands, `src/extension.ts` functions, and each service export.
2. For each behavior, search `src/test` for the function name, command id, and `p4` verb.
3. Mark it **covered** only when a test calls that behavior or asserts its `p4` argv and result.
4. Mark it **text-only** when a test only reads source or `package.json`.
5. Mark it **untested** when nothing in `src/test` exercises it.
6. Mark it **mock-shaped** when the fake `p4` output is simpler than real `-ztag` output, such as a local `clientFile` where `p4 fstat` often returns `//client/...`.
7. Mark it **live-only** when the check needs Cursor, VS Code, or a real Perforce server.

Report gaps in that order: untested commands, mock-shaped parsers, text-only UI checks, then live-only checks.

## Gaps already visible in this checkout

These are not counted by `npm test` today:

- `src/extension.ts` command handlers are not executed. Refresh, add, edit, delete, revert, shelve, submit, sync, resolve, auto-open, and diff have no extension-host test.
- `src/scm/vscodeScm.ts` and `src/scm/fileDecorations.ts` are not loaded by tests.
- `src/services/debounce.ts` has no test.
- `runP4` relogin and trust retry in `src/extension.ts` are untested.
- The sync test builds `p4 -x` with an empty file list, so live `p4 -x - sync` is not asserted.
- Deactivate during an in-flight refresh is not fully tested.
- The description editor UI is not opened in an extension host. Spec round-trip for a multiline description is tested.
- No test talks to a real `p4` server or opens the Source Control view.
- Quoted View path matching as one token is still untested.
- `src/extension.ts` Client Map command handlers, pickers, and confirmation dialogs are not executed.
- Live Cursor Client Map checks and live `p4 client -i` remain live-only.
- `src/extension.ts` Depot Browser command handlers are not executed.
- `src/depotBrowser/depotBrowserTree.ts` is not loaded by tests because it imports `vscode`.
- Live Cursor Depot Browser expand, menus, and `p4 depots`/`dirs`/`files`/`filelog` remain live-only.

When you find a new gap, name the behavior, the file that owns it, why the current tests miss it, and the smallest test that would count it.
