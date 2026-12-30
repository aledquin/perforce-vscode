# Perforce Source Control

Cursor / VS Code extension that shows Perforce work in the Source Control view.

The extension runs on the remote Linux host next to the `p4` CLI. Install it there, not on a local Windows machine.

## Version one

- Resolve `P4PORT`, then ticket login, then client discovery.
- One Source Control section per Perforce changelist, with a description bar on every changelist except Untracked.
- Default and numbered pending changelists, plus folder-scoped Untracked. Each changelist header shows the number and description, with the file count at the end of that line.
- Open, revert, move, shelve, resolve, path-scoped sync, and submit.
- Explorer Perforce submenu filtered by file state.
- Every `p4` command is written to the Perforce Output channel. Passwords and tickets stay out of that log.

The read-only depot browser and dedicated depot sidebar tree are later work.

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
