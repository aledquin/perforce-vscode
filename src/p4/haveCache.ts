export class HaveCache {
  private readonly entries = new Map<string, string>();

  async get(path: string, revision: string, load: () => Promise<string>): Promise<string> {
    const key = `${path}#${revision}`;
    const cached = this.entries.get(key);
    if (cached !== undefined) {
      return cached;
    }
    const value = await load();
    this.entries.set(key, value);
    return value;
  }

  clear(): void {
    this.entries.clear();
  }
}
