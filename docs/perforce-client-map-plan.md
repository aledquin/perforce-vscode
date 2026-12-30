# Perforce Client Map Panel

**Owner:** Alvaro Quintana Carvacho  
**Status:** Locked  
**Scope:** Planning only. No implementation in this document.  
**Checkout:** `af04f57` on `main`

This plan describes a Cursor panel for the Perforce client map. The panel lets the user add or remove files and tree directories from the current client's View. It is a narrow client-spec editor. It is not the Source Control changelist panel, not the client switcher, not the depot browser, and not the dedicated depot sidebar tree.

The locked version-one plan in `docs/perforce-scm-panel-plan.md` still lists a full client editor as a non-goal. This follow-up changes that one non-goal for View lines only. Root, AltRoots, Host, streams, client creation, and client switching stay out.

---

## 1. Current behavior

The extension already reads the client View. It does not edit it.

1. `discoverClients` lists clients with `p4 -ztag clients`, then reads each spec with `p4 -ztag client -o`.
2. `enrichClient` copies Root, Host, AltRoots, `View`, and `View0` lines onto the client mapping.
3. `assignProviders` turns those View lines into local `mappedPaths` and creates one Source Control provider per client.
4. Refresh later runs `p4 client -o` again for each assigned client. That second read does not rebuild `mappedPaths`.
5. If discovery fails and `perforce.client` is set, refresh keeps only Root and Host. That fallback mapping has no View.

`package.json` has no `contributes.views` and no tree view. `src/p4/writeQueue.ts` does not treat `client` as a write. There is no `p4 client -i` call.

Matcher limits that a map editor must not ignore:

- A `-` exclude for a subdirectory does not punch a hole in a larger claimed folder. Include `//alpha/...` plus exclude `//alpha/docs/...` still claims `/work/alpha`.
- A leading `+` overlay is treated as an include.
- Quoted View paths with spaces are split on whitespace and can fall back to the whole client root.
- An unquoted single-file mapping currently becomes a mapped file path.
- View matching is applied to each Root and AltRoot.

After a mapping change, Source Control follows `mappedPaths`. Opened files stay opened on the server. They disappear from the panel when they fall outside the new mapping. Sync and Untracked also follow `mappedPaths`. If `rootUriPath` changes, `ProviderRegistry.sync` disposes and recreates that client's Source Control provider.

---

## 2. Panel

Ship a sidebar tree named **Client Map**. Use the stable VS Code view API: `contributes.viewsContainers`, `contributes.views`, and `TreeDataProvider`. Do not put this tree inside Source Control groups.

The tree shows one root per active Perforce client. Under each client, show the current View lines in spec order:

- Include lines
- Exclude lines
- Overlay lines

Each row shows the depot side, the client side, and the local path when the current matcher can resolve one. A row that the matcher cannot resolve stays visible and is marked unresolved. The panel does not invent a local path.

Title actions:

- Refresh map
- Add directory
- Add file

Row actions:

- Remove mapping

The first ship uses tree actions only. Explorer Add to Client Map and Remove from Client Map stay a later follow-up inside this same panel, not a separate depot tree.

When more than one client is active, Add asks which client to edit. The default is the client that already claims the selected path. If no client claims it, the user picks from the active clients. The panel never silently uses the first session.

---

## 3. What may be edited

This panel edits View lines only.

Out of this panel:

- Root and AltRoots
- Host, Owner, Options, SubmitOptions, LineEnd
- Stream clients
- Creating or deleting a client
- Switching the active client
- Depot browsing, sync, or file open

A stream client is shown as read-only if discovery ever returns one. This plan does not add stream support.

---

## 4. Add and remove rules

### 4.1 Directory add

A directory add writes one include line:

```text
<depot-path>/... //<client>/<client-relative-path>/...
```

The client-relative path is the selected local directory under the client root or AltRoot that owns it. The depot path is resolved in this order:

1. `p4 where` on the local directory, when the server already maps it.
2. The nearest parent View line, rewritten for the new child path.
3. A prompt, only when both `p4 where` and the parent View line fail. The prompt default is the parent-derived depot path when one exists.

If the directory is already included, the add is a no-op and the panel says so.

### 4.2 File add

A file add writes one include line without `/...`:

```text
<depot-file> //<client>/<client-relative-file>
```

Depot-path resolution is the same as a directory add. A file that is already included is a no-op.

### 4.3 Remove

Remove asks for confirmation and names the View line, the local path, and the client.

- If the selected path has its own include line, delete that line.
- If the selected path is covered only by a broader include, append an exclude line for that path.
- If the selected row is already an exclude line, delete that exclude line. That restores the broader include.

The last remaining include line cannot be removed. The panel refuses that save and keeps the current View.

### 4.4 Paths the first ship must handle

The first ship handles unquoted directory and file lines, include, exclude, and overlay. Quoted paths with spaces stay visible. Add and remove of a quoted path is refused until the matcher can keep that path as one token.

Wildcards other than a trailing `/...` stay visible and read-only in the first ship.

---

## 5. Save path

Save is non-interactive:

1. `p4 -ztag client -o <client>`
2. Edit only the View lines
3. `p4 client -i` with the full spec on stdin

Never run interactive `p4 client`. Never log the spec body if a later change puts secrets on stdin. Command lines still go to the Perforce Output channel.

`client` becomes a write verb in `src/p4/writeQueue.ts`, serialized per client with the other writes.

Before `p4 client -i`, rebuild the proposed mapping with `assignProviders`. If the new View would overlap another active client, refuse the save and show the overlap path and client names. That matches current discovery.

If `p4 client -i` fails, keep the old View, show the server error, and do not refresh providers.

After a successful save, run the normal coalesced refresh so discovery rereads the spec, remaps providers, and reloads Source Control. Do not keep a second mapping cache in the tree.

Also fix the `perforce.client` fallback so it keeps View, AltRoots, Root, and Host from `p4 client -o`. A map save is useless if the next refresh drops the View.

---

## 6. Matcher work required by this panel

Removing a subdirectory from a broad include only works if the matcher honors a subdirectory exclude. This panel therefore includes a matcher fix:

- Keep include matching as it works today.
- After includes, drop or split a mapped folder when an exclude covers part of it, so `/work/alpha/docs` is no longer claimed by `/work/alpha`.
- Keep overlap refusal on the resulting mapped paths.

Without that fix, Remove can write a correct exclude line and Source Control will still show the removed folder.

Quoted-path matching can wait until a later ship. The first ship refuses those edits.

---

## 7. After remove

- Confirm before remove.
- Do not revert, sync, or delete local files as part of a map edit.
- Opened files that fall outside the new mapping stay opened on the server and leave the Source Control list.
- Untracked and dirty rows follow the new mapped folders.
- Sync Open Folders uses the new `mappedPaths`.
- If the edited client no longer maps any open Explorer folder, that client's provider goes away. Other clients stay.

The confirmation text says that the mapping changes, and that opened files outside the new map stay opened but leave the panel.

---

## 8. Tests

Write the failing test first. Use fake `p4` output. Do not invent live server output.

Smallest tests for the first ship:

- Parse and render View, View0, exclude, and overlay lines.
- Discovery copies View lines from `p4 client -o`.
- Fallback client mapping keeps View lines.
- Directory add builds `//depot/dir/... //client/dir/...`.
- File add builds a line without `/...`.
- Remove of an exact include deletes that line.
- Remove of a child path appends an exclude line.
- Subdirectory exclude stops claiming the excluded folder.
- Overlap after a proposed View edit is refused.
- Spec round-trip keeps unrelated client fields and changes only View.
- `p4 client -i` stdin is the edited spec, and `client` is queued as a write.
- Failed `client -i` does not refresh providers.

Live-only checks, on the remote Linux client:

- Add a directory, refresh, and see the new mapped folder in Source Control.
- Remove a subdirectory and see it leave Source Control.
- Confirm a refused overlap.
- Confirm the Client Map tree in Cursor.

`npm test` remains a compile-and-unit gate. It is not Cursor UI proof.

---

## 9. Suggested build order

1. Matcher tests and subdirectory-exclude fix.
2. View parse and tree model, still read-only.
3. Client Map tree in the sidebar.
4. Spec read, View edit, `p4 client -i`, write queue, overlap refusal.
5. Add directory, add file, remove, confirmation.
6. Fallback View mapping, refresh after save.
7. Explorer add/remove menus stay later. The first ship stops at tree actions.

Each step should be usable on its own against a fake `p4` runner. Live checks stay on Alvaro's client.

---

## 10. Decisions for Alvaro

Decisions 1 through 13 are locked. No open questions remain.

1. **Surface. Decided.** Sidebar Client Map tree on the stable views API. Not a Source Control group, not the depot browser, not the depot sidebar tree.
2. **Plan exception. Decided.** Allow a View-only editor. Keep the full client editor, client switcher, streams, and client creation out.
3. **Edit scope. Decided.** View lines only. Root and AltRoots stay read-only.
4. **Active client. Decided.** If several providers are active, Add uses the client that claims the path, otherwise asks. Never default to the first session.
5. **Add lines. Decided.** Directories use `/...`. Files do not. Depot path comes from `p4 where`, then the parent View line, then a prompt.
6. **Remove lines. Decided.** Delete an exact include. Otherwise append an exclude. Removing an exclude restores the broader include. Refuse to delete the last include.
7. **Quoted and extra wildcards. Decided.** Show them. Refuse add/remove until matching can keep those paths intact.
8. **Save. Decided.** `p4 client -o`, edit View, `p4 client -i` on stdin. Queue `client` as a write. Refuse overlap. Refresh after success.
9. **Matcher. Decided.** Fix subdirectory exclude matching in this same panel, because Remove depends on it.
10. **After remove. Decided.** Confirm. Do not revert or delete local files. Hide unmapped rows. Leave opened files opened on the server.
11. **Fallback. Decided.** `perforce.client` keeps View and AltRoots.
12. **Explorer menus. Decided.** The first ship uses tree actions only. Explorer Add to Client Map and Remove from Client Map stay later.
13. **Failed `p4 where`. Decided.** If `p4 where` fails, use the parent View line. Prompt only when that parent derivation also fails.

---

## 11. Out of scope

- Full client editor
- Client switcher
- Read-only depot browser
- Dedicated depot sidebar tree
- Streams
- Creating a client
- Root and AltRoot editing
- Sync or revert as part of a map edit
- Agent or Composer awareness

---

## Review checklist

- The panel is a client View editor, separate from Source Control and from the later depot tree.
- The version-one full-client-editor non-goal changes only for View lines.
- Add and remove rules name the View lines they write.
- Save uses `p4 client -o` and `p4 client -i`, queues the write, and refuses overlap.
- Subdirectory exclude matching is part of this panel, because Remove depends on it.
- Tests are listed as unit cases plus live-only Cursor and `p4` checks.
- The first ship uses tree actions only. Explorer add/remove menus stay later.
- If `p4 where` fails, Add uses the parent View line and prompts only when that also fails.
- Thirteen decisions are locked. Implementation still waits for an explicit go.
