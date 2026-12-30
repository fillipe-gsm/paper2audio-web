import { describe, expect, it, vi } from "vitest";

import { createStore } from "../../site/assets/js/app/state.js";

describe("createStore", () => {
  it("reads and merges state", () => {
    const store = createStore({ count: 0, label: "idle" });

    expect(store.get()).toEqual({ count: 0, label: "idle" });
    store.set({ count: 1 });
    expect(store.get()).toEqual({ count: 1, label: "idle" });
  });

  it("accepts an updater function", () => {
    const store = createStore({ count: 1 });
    store.set((current) => ({ count: current.count + 1 }));
    expect(store.get().count).toBe(2);
  });

  it("notifies subscribers and can unsubscribe", () => {
    const store = createStore({ count: 0 });
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.set({ count: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ count: 1 });

    unsubscribe();
    store.set({ count: 2 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
