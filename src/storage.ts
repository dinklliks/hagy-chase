// Saved settings live in localStorage, which may be missing or throw (private mode, blocked
// storage, plain Node). Everything that saves takes a `KeyValueStorage` so tests pass a fake,
// and treats `undefined` as "nothing saved, nothing saves". Ported from the old game's state.ts.

/** The subset of the Web Storage API the game uses (lets tests pass a fake). */
export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** localStorage when available; undefined in private modes or runtimes that throw or lack it. */
export function defaultStorage(): KeyValueStorage | undefined {
  try {
    return globalThis.localStorage ?? undefined
  } catch {
    return undefined
  }
}
