export function viewLinesFromFormSpec(spec: string): string[] {
  const lines = spec.split(/\r?\n/);
  const view: string[] = [];
  let inView = false;
  for (const line of lines) {
    if (/^View:\s*$/.test(line) || /^View:\s+\S/.test(line)) {
      inView = true;
      const inline = line.replace(/^View:\s*/, "").trim();
      if (inline) {
        view.push(inline);
      }
      continue;
    }
    if (inView) {
      if (/^\S/.test(line) && line.trim() !== "") {
        break;
      }
      const value = line.replace(/^\t/, "").trim();
      if (value) {
        view.push(value);
      }
    }
  }
  return view;
}

export function replaceViewInFormSpec(spec: string, viewLines: string[]): string {
  const lines = spec.split(/\r?\n/);
  const kept: string[] = [];
  let skipping = false;
  let replaced = false;
  for (const line of lines) {
    if (/^View:\s*$/.test(line) || /^View:\s+\S/.test(line)) {
      kept.push("View:");
      for (const viewLine of viewLines) {
        kept.push(`\t${viewLine}`);
      }
      skipping = true;
      replaced = true;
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
  if (!replaced) {
    if (kept.length > 0 && kept[kept.length - 1] !== "") {
      kept.push("");
    }
    kept.push("View:");
    for (const viewLine of viewLines) {
      kept.push(`\t${viewLine}`);
    }
    kept.push("");
  }
  return kept.join("\n");
}

export function streamFromFormSpec(spec: string): string | undefined {
  const match = spec.match(/^Stream:\s*(.*)$/m);
  const value = match?.[1]?.trim();
  return value ? value : undefined;
}

export function isStreamClientSpec(spec: string): boolean {
  return Boolean(streamFromFormSpec(spec));
}
