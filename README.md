# perforce-vscode

Cursor / VS Code extension that adds a Perforce Source Control panel.

This first milestone registers one Source Control provider per Perforce client. Each provider covers only its mapped folder. Sibling folders under one Explorer root can map to separate clients. Overlapping client mappings on the same path are refused.

## Runtime

- Linux only
- `extensionKind`: workspace, so the extension runs on the remote Linux host
- Spawns the official `p4` CLI
- Ticket values and passwords are omitted from logs

## Develop

```bash
npm install
npm test
```

Install the built extension on the remote Linux host, not on a local Windows machine.
