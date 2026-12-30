---
name: perforce-scm-client-view
description: Explain how the extension currently reads, matches, and edits a Perforce client View. Use when asked about client mapping, View lines, or the Client Map panel.
---

# Client View

Use this skill for the current client View path. Trust the code over this text when they differ.

## What the View is here

A Perforce client View is the list of depot-to-client mapping lines on the client spec. In this extension that list decides which local folders a Source Control provider claims. It is not the Source Control changelist panel, and it is not a depot tree.

The current checkout reads that View and edits View lines from the Client Map tree. Save uses form `p4 client -o`, then `p4 client -i`.

## Where the View is read

1. `discoverClients` in `src/discovery/discoverClients.ts` lists clients with `p4 -ztag clients`, then calls `p4 -ztag client -o <name>` for each listed client.
2. `enrichClient` copies `View` and numbered `View0`, `View1`, ... lines from that spec onto the client mapping.
3. `parseZtagClients` in `src/p4/parseClients.ts` stores those lines on `ClientMapping.view`.
4. `assignProviders` in `src/discovery/assignProviders.ts` turns the View into local mapped paths before creating one provider per client.
5. `refreshNow` in `src/extension.ts` later runs `p4 client -o` again for each assigned client. That later read does not rebuild `mappedPaths`.

If discovery fails and `perforce.client` is set, `refreshNow` loads that client spec and keeps Root, Host, AltRoots, and View.

## How matching works today

`applyClientView` in `src/discovery/assignProviders.ts`:

- An empty View leaves the claimed Explorer or root path unchanged.
- A line that starts with `-` is treated as an exclude. A leading `+` is stripped and the line is treated as an include.
- The matcher uses the second whitespace-separated token as the client side. It ignores the depot side.
- The client side must be `//<client>`, `//<client>/...`, or a path under `//<client>/`. A trailing `/...` is removed, then the remainder is joined to each client root.
- Include paths keep a claimed folder when the folder is inside the include, or shrink the claim to the include when the include sits inside the claimed folder.
- After includes, a mapped path is dropped when that whole mapped path sits inside an exclude path. A subdirectory exclude stays on the assignment as `excludedPaths`, and `providerClaimsPath` refuses files under that exclude.

Example shape: include `//alpha/...`, exclude `//alpha/docs/...`, claimed `/work/alpha`. The mapped path stays `/work/alpha`, and `/work/alpha/docs` is no longer claimed.

Quoted View paths, wildcards other than a trailing `/...`, and single-file mappings are not handled as separate cases. The matcher splits on whitespace, so a quoted path with spaces would not stay one token.

## Tests that exist

`src/test/viewMatch.test.ts` covers:

- Parsing one `View0` line from tagged client output.
- Claiming only `/work/alpha/src` when the View maps `//alpha/src/...`.
- Leaving an Explorer folder unclaimed when it sits outside that include, such as `/work/alpha/docs`.
- A subdirectory `-` exclude that stops claiming `/work/alpha/docs`.
- A leading `+` overlay treated as an include.

The Explorer-folder miss is an include miss. The subdirectory case is the exclude-line test.

`src/test/clientMap.test.ts` covers View parse, tree order, discovery View copy, fallback View, add/remove line edits, spec round-trip, `client -i` stdin, overlap refusal, and failed save.

## Gaps to name when asked

- No test covers quoted-path matching as one token, or AltRoots plus View together.
- Live `p4 client -o` output still needs a real server. Do not invent that output.
- The Client Map tree, pickers, and confirmation dialogs are live-only Cursor checks.
- Explorer Add to Client Map and Remove from Client Map are still later work.
