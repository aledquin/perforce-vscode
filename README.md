# Perforce Source Control

Cursor / VS Code extension that shows Perforce work in the Source Control view.

This repository currently contains **milestone 1** only: one Source Control provider per Perforce client.

## Milestone 1

- Runs as a workspace extension on the remote Linux host, next to the `p4` CLI.
- Creates one `SourceControl` provider per matched Perforce client.
- Sibling folders under one Explorer root get separate providers when they map to different clients.
- Each provider claims only its own mapped folder. Files outside every mapping stay unclaimed.
- Overlapping client mappings on the same path are unsupported. The extension detects that case and refuses to guess.

The changelist happy path (open, submit, shelve, sync, untracked, depot browser) is not in this milestone.

## Develop

```bash
npm install
npm test
```

Load the folder as an extension development host on Linux with `p4` on `PATH`.
