export class Busy extends Error {
  constructor() {
    super("Os cálculos estão ocupados. Tente novamente em instantes.");
  }
}

export class Slots {
  private active = 0;
  private readonly waiting = new Set<() => void>();

  constructor(
    private readonly capacity = 2,
    private readonly waitMs = 2000,
  ) {}

  async run<T>(signal: AbortSignal | undefined, task: () => Promise<T>): Promise<T> {
    signal?.throwIfAborted();
    if (this.active < this.capacity) this.active++;
    else await this.wait(signal);
    try {
      signal?.throwIfAborted();
      return await task();
    } finally {
      const next = this.waiting.values().next().value;
      if (next) next();
      else this.active--;
    }
  }

  private wait(signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        this.waiting.delete(admit);
      };
      const admit = () => {
        cleanup();
        resolve();
      };
      const cancel = () => {
        cleanup();
        reject(signal?.reason ?? new Busy());
      };
      const timer = setTimeout(cancel, this.waitMs);
      this.waiting.add(admit);
      signal?.addEventListener("abort", cancel, { once: true });
    });
  }
}
