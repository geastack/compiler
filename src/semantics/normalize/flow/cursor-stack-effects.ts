type Frame<Cursor> = ReadonlySet<Cursor>
type Frames<Cursor> = readonly Frame<Cursor>[]

const sameFrame = <Cursor>(left: Frame<Cursor>, right: Frame<Cursor>): boolean =>
  left === right || (left.size === right.size && [...left].every((cursor) => right.has(cursor)))

const sameFrames = <Cursor>(left: Frames<Cursor>, right: Frames<Cursor>): boolean =>
  left === right || (left.length === right.length && left.every((frame, index) => sameFrame(frame, right[index]!)))

/**
 * A stack effect retains one frame inventory per possible depth. Joining
 * different paths of the same depth widens each frame's possible owners.
 * Depth alternatives remain distinct so a pop reads each actual top.
 * Frame sets and arrays are immutable and can be shared across branches.
 */
export class CursorStackEffects<Cursor> {
  private paths = new Map<number, Frames<Cursor>>([[0, []]])

  constructor(private floor: 'empty' | 'caller' = 'empty') {}

  /** Whether every path has exhausted its tracked suffix. */
  get isEmpty(): boolean {
    return this.paths.size === 1 && this.paths.has(0)
  }

  /** Whether exhausting the suffix exhausts the runtime stack. */
  get hasKnownEmptyFloor(): boolean {
    return this.floor === 'empty'
  }

  clone(): CursorStackEffects<Cursor> {
    const clone = new CursorStackEffects<Cursor>(this.floor)
    clone.paths = new Map(this.paths)
    return clone
  }

  replace(other: CursorStackEffects<Cursor>): void {
    this.paths = new Map(other.paths)
    this.floor = other.floor
  }

  same(other: CursorStackEffects<Cursor>): boolean {
    if (this.floor !== other.floor || this.paths.size !== other.paths.size) return false
    for (const [depth, frames] of this.paths) {
      const otherFrames = other.paths.get(depth)
      if (otherFrames === undefined || !sameFrames(frames, otherFrames)) return false
    }
    return true
  }

  private add(frames: Frames<Cursor>): void {
    const held = this.paths.get(frames.length)
    if (held === undefined) {
      this.paths.set(frames.length, frames)
    } else if (!sameFrames(held, frames)) {
      this.paths.set(
        frames.length,
        held.map((frame, position) => {
          const incoming = frames[position]!
          return sameFrame(frame, incoming) ? frame : new Set([...frame, ...incoming])
        })
      )
    }
  }

  join(other: CursorStackEffects<Cursor>): void {
    if (other.floor === 'caller') this.floor = 'caller'
    for (const frames of other.paths.values()) this.add(frames)
  }

  push(frame: Frame<Cursor>): void {
    this.paths = new Map([...this.paths].map(([depth, frames]) => [depth + 1, [...frames, frame]]))
  }

  /** Return null without changing the stack if any path may consume a caller frame. */
  pop(): ReadonlySet<Cursor> | null {
    if (this.floor === 'caller' && this.paths.has(0)) return null
    const before = this.paths
    const sources = new Set<Cursor>()
    this.paths = new Map()
    for (const frames of before.values()) {
      const top = frames.at(-1)
      if (top) for (const cursor of top) sources.add(cursor)
      this.add(top ? frames.slice(0, -1) : frames)
    }
    return sources
  }

  /** The authenticated loop test prevents empty paths from entering its body. */
  discardEmptyPath(): void {
    this.paths.delete(0)
  }

  /**
   * A guarded drain must decrease its maximum depth on each iteration.
   * Every retained frame must come from a strictly deeper input prefix.
   */
  strictlyShrinks(before: CursorStackEffects<Cursor>): boolean {
    if (this.floor !== before.floor) return false
    const priorPaths = [...before.paths.values()]
    for (const frames of this.paths.values()) {
      if (
        !priorPaths.some((prior) => frames.length < prior.length && frames.every((frame, position) => sameFrame(frame, prior[position]!)))
      )
        return false
    }
    return true
  }
}
