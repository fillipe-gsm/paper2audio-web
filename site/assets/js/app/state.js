/** A tiny observable store. Components read state; main.js composes them. */

/**
 * @template T
 * @param {T} initial
 */
export function createStore(initial) {
  /** @type {T} */
  let state = initial;
  /** @type {Set<(state: T) => void>} */
  const listeners = new Set();

  return {
    /** @returns {T} */
    get() {
      return state;
    },

    /**
     * @param {Partial<T> | ((current: T) => T)} patch
     * @returns {T}
     */
    set(patch) {
      state =
        typeof patch === "function"
          ? /** @type {(current: T) => T} */ (patch)(state)
          : { ...state, ...patch };
      for (const listener of listeners) listener(state);
      return state;
    },

    /**
     * @param {(state: T) => void} listener
     * @returns {() => void}
     */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
