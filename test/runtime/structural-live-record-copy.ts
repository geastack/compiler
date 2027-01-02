// The middle record is a live view. A subsequent narrower read must see the
// source values, including the write after assignment.
interface Actual {
  width: number
  height: number
  aa: string
  samples: number
  screen?: number
}
interface Summary {
  width: number
  height: number
  aa: string
}
class Graphics {
  declare actual: Actual | undefined
  resize(): void {
    const next = { width: 1280, height: 1080, aa: 'DLAA', samples: 1, extra: true }
    this.actual = next
    next.width = 1920
  }
}
function report<T extends { graphics: { actual: Summary | undefined } }>(app: T): void {
  const { width, height, aa } = app.graphics.actual!
  console.log(width + 'x' + height + ' ' + aa)
}
const graphics = new Graphics()
graphics.resize()
//! expect: 1920x1080 DLAA
report({ graphics })
