---
name: perforce-scm-client-view
description: Explain how the extension currently reads and matches a Perforce client View. Use when asked about client mapping, View lines, or a future client-map panel.
---

# Client View

Use this skill for the current read-only client View path. Trust the code over this text when they differ.

## What the View is here

A Perforce client View is the list of depot-to-client mapping lines on the client spec. In this extension that list decides which local folders a Source Control provider claims. It is not the Source Control changelist panel, and it is not a depot tree.

The current checkout reads that View. It does not edit it. There is no `p4 client -i` call.

## Where the View is read

1. `discoverClients` in `src/discovery/discoverClients.ts` lists clients with `p4 -ztag clients`, then calls `p4 -ztag client -o <name>` for each listed client.
2. `enrichClient` copies `View` and numbered `View0`, `View1`, ... lines from that spec onto the client mapping.
3. `parseZtagClients` in `src/p4/parseClients.ts` stores those lines on `ClientMapping.view`.
4. `assignProviders` in `src/discovery/assignProviders.ts` turns the View into local mapped paths before creating one provider per client.
5. `refreshNow` in `src/extension.ts` later runs `p4 client -o` again for each assigned client. That later read does not rebuild `mappedPaths`.

If discovery fails and `perforce.client` is set, `refreshNow` loads that client spec and currently keeps only `Root` and `Host`. That fallback mapping has no `view` field, so assignment uses the client roots.

## How matching works today

`applyClientView` in `src/discovery/assignProviders.ts`:

- An empty View leaves the claimed Explorer or root path unchanged.
- A line that starts with `-` is treated as an exclude. A leading `+` is stripped and the line is treated as an include.
- The matcher uses the second whitespace-separated token as the client side. It ignores the depot side.
- The client side must be `//<client>`, `//<client>/...`, or a path under `//<client>/`. A trailing `/...` is removed, then the remainder is joined to each client root.
- Include paths keep a claimed folder when the folder is inside the include, or shrink the claim to the include when the include sits inside the claimed folder.
- After includes, a mapped path is dropped only when that whole mapped path sits inside an exclude path.

That last rule means a `-` line for a subdirectory does not currently punch a hole in a larger claimed folder. Example shape: include `//alpha/...`, exclude `//alpha/docs/...`, claimed `/work/alpha`. The mapped path stays `/work/alpha` because `/work/alpha` is not inside `/work/alpha/docs`.

Quoted View paths, wildcards other than a trailing `/...`, and single-file mappings are not handled as separate cases. The matcher splits on whitespace, so a quoted path with spaces would not stay one token.

## Tests that exist

`src/test/viewMatch.test.ts` covers:

- Parsing one `View0` line from tagged client output.
- Claiming only `/work/alpha/src` when the View maps `//alpha/src/...`.
- Leaving an Explorer folder unclaimed when it sits outside that include, such as `/work/alpha/docs`.

The third case is an include miss. It is not a `-` exclude-line test.

`src/test/discoverClients.test.ts` checks host matching. Its fake `p4 client -o` replies have no View lines.

## Gaps to name when asked

- No test covers a `-` exclude line or a `+` overlay line.
- No test covers quoted paths, single-file mappings, or AltRoots plus View together.
- No test asserts that discovery copies View lines from `p4 client -o`.
- The `perforce.client` fallback View path is untested.
- No test writes a client spec.
- Live `p4 client -o` output still needs a real server. Do not invent that output.

When a later change edits the View, name the write path, the refresh that must remap providers, and the smallest tests for include, exclude, overlap refusal, and spec round-trip.
