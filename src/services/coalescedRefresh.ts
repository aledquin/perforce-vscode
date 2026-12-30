export class CoalescedRefresh {
  private chain: Promise<void> = Promise.resolve();
  private scheduled = false;
  private dirty = false;

  constructor(private readonly work: () => Promise<void>) {}

  request(): Promise<void> {
    this.dirty = true;
    if (!this.scheduled) {
      this.scheduled = true;
      this.chain = this.chain.then(
        () => this.drain(),
        () => this.drain(),
      );
    }
    return this.chain;
  }

  private async drain(): Promise<void> {
    try {
      while (this.dirty) {
        this.dirty = false;
        await this.work();
      }
    } finally {
      this.scheduled = false;
    }
    if (this.dirty) {
      await this.request();
    }
  }
}
