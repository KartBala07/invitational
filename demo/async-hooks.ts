/**
 * Stands in for Node's AsyncLocalStorage, which browsers don't have and convex-test needs.
 * A value lasts until the work it was set for finishes. That is only right because backend.ts
 * runs one call at a time, so nothing else can look at the value in between.
 */
const all: AsyncLocalStorage<unknown>[] = [];
export class AsyncLocalStorage<T> {
  private value: T | undefined;
  constructor() { all.push(this); }
  getStore() { return this.value; }
  run<R>(value: T, work: () => R): R { return this.during(value, work); }
  exit<R>(work: () => R): R { return this.during(undefined, work); }
  private during<R>(value: T | undefined, work: () => R): R {
    const before = this.value;
    this.value = value;
    const restore = () => { this.value = before; };
    let result: R;
    try { result = work(); } catch (e) { restore(); throw e; }
    if (result instanceof Promise) return result.finally(restore) as R;
    restore();
    return result;
  }
}
/** The values set right now. convex-test keeps its database in one of them. */
export const current = () => all.map((storage) => storage.getStore());
