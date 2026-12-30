# Perforce Source Control

Cursor / VS Code extension that shows Perforce work in the Source Control view.

The extension runs on the remote Linux host next to the `p4` CLI. Install it there, not on a local Windows machine.

## Version one

- Resolve `P4PORT`, then ticket login, then client discovery.
- One Source Control provider per Perforce client, with Default, numbered changelists, shelves, and Untracked as groups.
- Default and numbered pending changelists, plus folder-scoped Untracked. Each changelist header shows the number and description, with the file count at the end of that line.
- Open, revert, move, shelve, resolve, path-scoped sync, and submit.
- Explorer Perforce submenu filtered by file state.
- File lists go through `p4 -x`, independent `p4` commands run in the background, and each running process id is written to the Perforce Output channel.
- Hung metadata commands time out after 15 seconds. `p4 status` and `p4 sync` get a longer idle timeout, and a maxresults failure is retried on the folder's immediate children.
- Every `p4` command is written to the Perforce Output channel. Passwords and tickets stay out of that log.

The living task list is `docs/perforce-scm-checklist.md`. The read-only depot browser and dedicated depot sidebar tree are later work.

## Develop

```bash
npm install
npm test
npm run package
```

Install the Linux VSIX on the remote host:

```bash
cursor --install-extension perforce-scm-0.1.0.vsix
```
