import { expect, test } from "vitest";
import { AsyncLocalStorage, current } from "../../demo/async-hooks.ts";

test("the stand-in for AsyncLocalStorage keeps a value through waiting, nesting and errors", async () => {
  const store = new AsyncLocalStorage<string>();
  const pause = () => new Promise((resolve) => setTimeout(resolve, 1));
  const result = await store.run("outer", async () => {
    await pause();
    expect(store.getStore()).toBe("outer");
    await store.run("inner", async () => { await pause(); expect(store.getStore()).toBe("inner"); });
    expect(store.getStore()).toBe("outer");
    expect(store.exit(() => store.getStore())).toBeUndefined();
    await expect(store.run("fails", async () => { await pause(); throw new Error("no"); })).rejects.toThrow("no");
    expect(() => store.run("fails", () => { throw new Error("now"); })).toThrow("now");
    expect(current()).toContain("outer");
    return store.getStore();
  });
  expect(result).toBe("outer");
  expect(store.getStore()).toBeUndefined();
});
