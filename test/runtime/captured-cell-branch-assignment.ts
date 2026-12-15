class NativeRenderingContext {
  getContextAttributes(): { alpha: boolean } {
    return { alpha: true }
  }
}

function captureAlpha(context: NativeRenderingContext | null, alpha: boolean): () => boolean {
  let selectedAlpha: boolean

  if (context !== null) {
    selectedAlpha = context.getContextAttributes().alpha
  } else {
    selectedAlpha = alpha
  }

  return () => selectedAlpha
}

//! expect: context true
//! expect: fallback true
console.log('context', captureAlpha(new NativeRenderingContext(), false)())
console.log('fallback', captureAlpha(null, true)())

// A callback can change the next invocation's branch even when every
// synchronous call seen at initialization takes the other path.
class Cursor {
  held = false
  pending = false
  position = 0
  target = 0
  mode = 'idle'
  values = [false, false, false]

  move(delta: number) {
    this.target = this.position + delta
    this.pending = this.target !== this.position
  }

  update() {
    if (this.held && !this.pending) this.move(1)
    if (this.pending) {
      this.position += this.position < this.target ? 1 : -1
      if (this.position === this.target) this.pending = false
    }
    return this.position
  }

  read() {
    if (this.mode === 'active') return this.values[this.position] ? 1 : 0
    return -1
  }
}

const cursor = new Cursor()
const advance = () => cursor.update()
const sample = () => cursor.read()
//! expect: idle 0 -1
console.log('idle', advance(), sample())
cursor.held = true
//! expect: held 1
console.log('held', advance())
cursor.held = false
cursor.mode = 'active'
cursor.values[2] = true
cursor.move(1)
//! expect: forward 2 1 false
console.log('forward', advance(), sample(), cursor.pending)
cursor.move(-2)
//! expect: reverse 1 true 0 false
console.log('reverse', advance(), cursor.pending, advance(), cursor.pending)
//! expect: cleared 0
console.log('cleared', sample())

let active = false
let revision = 0
async function transition(enabled: boolean): Promise<number> {
  active = enabled
  const token = ++revision
  if (!enabled) return -1
  await Promise.resolve()
  if (!active || token !== revision) return 0
  return token
}

async function exerciseTransitions() {
  const request = () => transition(true)
  const interrupted = request()
  const stopped = await transition(false)
  const stale = await interrupted
  const next = await request()
  console.log('transition', stopped, stale, next)
}

//! expect: transition -1 0 3
void exerciseTransitions()

// A local snapshot of a nullable result can change between invocations.
let current: Cursor | null = null
function lookup(): Cursor | null {
  return current
}

function consume(): number {
  const item = lookup()
  if (item === null) return -1
  return item.read()
}

function replace(item: Cursor | null) {
  current = item
}

//! expect: absent -1
console.log('absent', consume())
replace(cursor)
cursor.values[0] = true
//! expect: present 1
console.log('present', consume())
replace(null)
//! expect: removed -1
console.log('removed', consume())
