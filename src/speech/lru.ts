/** A small least-recently-used cache bounded by entry count and total weight (bytes). */
export class Lru<V> {
  private readonly map = new Map<string, V>();
  private weight = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly maxWeight: number = Infinity,
    private readonly weigh: (value: V) => number = () => 1,
  ) {}

  get size(): number {
    return this.map.size;
  }

  get totalWeight(): number {
    return this.weight;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  /** Returns the value and marks it as most recently used. */
  get(key: string): V | undefined {
    const value = this.map.get(key);
    if (value === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  set(key: string, value: V): void {
    this.delete(key);
    const weight = this.weigh(value);
    // Something too big to ever fit is simply not cached.
    if (weight > this.maxWeight || this.maxEntries < 1) return;
    this.map.set(key, value);
    this.weight += weight;
    for (const oldest of this.map.keys()) {
      if (this.map.size <= this.maxEntries && this.weight <= this.maxWeight) break;
      this.delete(oldest);
    }
  }

  delete(key: string): boolean {
    const value = this.map.get(key);
    if (value === undefined) return false;
    this.map.delete(key);
    this.weight -= this.weigh(value);
    return true;
  }

  clear(): void {
    this.map.clear();
    this.weight = 0;
  }

  keys(): string[] {
    return [...this.map.keys()];
  }
}
