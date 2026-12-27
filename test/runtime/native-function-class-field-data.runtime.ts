//! expect: 0
//! expect: 5
//! expect: 8

export {}
let active = 0

function controls() {
  const update = (time: number) => {
    active = time
  }
  update.settings = () => ({ active })
  update.clear = () => {
    active = 0
  }
  return update
}
class Renderer {
  update: ReturnType<typeof controls> | null = null
  load() {
    this.update = controls()
  }
  tick(time: number) {
    this.update?.(time)
  }
}
const renderer = new Renderer()
renderer.tick(-1)
console.log(active)
renderer.load()
renderer.tick(5)
console.log(active)
renderer.tick(8)
console.log(active)
