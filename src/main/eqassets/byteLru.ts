// eqassets/byteLru.ts - a least-recently-used map with a BYTE ceiling (perf plan M3, 2026-12-03).
//
// `ipc/eqModel.ts` used to keep every PFS archive it ever opened, buffer and parsed WLD, for the
// life of the process: browse a dozen races and a few hundred items and main held all of
// global*_chr, gequip* and lgequip* at once. A miss is only a re-read of a local file, so the
// cache is now bounded by what it holds rather than by how long the session has run.
//
// PURE and Electron-free so `tests/byteLru.test.mts` can drive it directly. A null value (an
// archive that is not on disk) is cached too, at zero weight, so a missing file is not re-probed
// on every request; it never pushes anything out.
//
// THE NEWEST ENTRY IS NEVER EVICTED, even when it alone is over the cap: a request that needs one
// big archive must get it, and dropping the thing just read would make the next line re-read it.

export class ByteLru<V> {
  private readonly map = new Map<string, { value: V; bytes: number }>()
  private held = 0

  constructor(private readonly capBytes: number) {}

  /** The value, marking it most recently used; undefined on a miss. */
  get(key: string): V | undefined {
    const hit = this.map.get(key)
    if (hit === undefined) return undefined
    this.map.delete(key)
    this.map.set(key, hit)
    return hit.value
  }

  /** Insert (or replace) one value and evict the oldest until the cap holds again. */
  set(key: string, value: V, bytes: number): void {
    const prior = this.map.get(key)
    if (prior !== undefined) {
      this.held -= prior.bytes
      this.map.delete(key)
    }
    const weight = Math.max(0, bytes)
    this.map.set(key, { value, bytes: weight })
    this.held += weight
    for (const [oldest, entry] of this.map) {
      if (this.held <= this.capBytes || oldest === key) break
      this.map.delete(oldest)
      this.held -= entry.bytes
    }
  }

  /** What the held entries weigh, in the caller's units. */
  bytes(): number {
    return this.held
  }

  size(): number {
    return this.map.size
  }

  clear(): void {
    this.map.clear()
    this.held = 0
  }
}
