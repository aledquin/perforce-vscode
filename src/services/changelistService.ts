export type SubmitCheck = {
  description: string;
  files: string[];
  unresolved: boolean;
};

export function canSubmitChangelist(input: SubmitCheck): { ok: true } | { ok: false; reason: string } {
  if (!input.description.trim()) {
    return { ok: false, reason: "Submit is blocked because the changelist description is empty." };
  }
  if (input.files.length === 0) {
    return { ok: false, reason: "Submit is blocked because the changelist is empty." };
  }
  if (input.unresolved) {
    return { ok: false, reason: "Submit is blocked while files remain unresolved." };
  }
  return { ok: true };
}

export function stripFilesFromChangeSpec(spec: string): string {
  const lines = spec.split(/\r?\n/);
  const kept: string[] = [];
  let skippingFiles = false;
  for (const line of lines) {
    if (/^Files:\s*$/.test(line)) {
      skippingFiles = true;
      continue;
    }
    if (skippingFiles) {
      if (/^\S/.test(line) && line.trim() !== "") {
        skippingFiles = false;
      } else {
        continue;
      }
    }
    kept.push(line);
  }
  return kept.join("\n");
}

export function parseCreatedChangelistNumber(stdout: string): string | undefined {
  const match = stdout.match(/Change\s+(\d+)\s+created/i);
  return match?.[1];
}

export function descriptionFromSpec(spec: string): string {
  const match = spec.match(/Description:\s*\n((?:\t.*\n?)*)/);
  return (match?.[1] ?? "").replace(/^\t/gm, "").replace(/\n$/, "");
}

export function descriptionEditToSave(typed: string, saved: string): string | undefined {
  const next = typed.trim();
  if (!next || next === saved.trim()) {
    return undefined;
  }
  return next;
}

export function replaceDescription(spec: string, description: string): string {
  const lines = spec.split(/\r?\n/);
  const kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    if (/^Description:\s*$/.test(line) || /^Description:\s+/.test(line)) {
      kept.push("Description:");
      for (const descLine of description.split(/\r?\n/)) {
        kept.push(`\t${descLine}`);
      }
      skipping = true;
      continue;
    }
    if (skipping) {
      if (/^\S/.test(line) && line.trim() !== "") {
        skipping = false;
      } else {
        continue;
      }
    }
    kept.push(line);
  }
  return kept.join("\n");
}
