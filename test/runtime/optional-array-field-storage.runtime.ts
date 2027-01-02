//! expect: 9
//! expect: 10
//! expect: 0
export {}
class Vec {
  x = 2
  y = 3
  z = 4
}
interface Street {
  lamps?: readonly { x: number; y: number; z: number }[]
}
class Scene {
  data: { lamps?: Vec[] } = { lamps: [new Vec()] }
}
function make(scene: Scene): Street {
  return { lamps: scene.data.lamps }
}
class World {
  constructor(public map: Street) {}
  read() {
    let total = 0
    for (const { x, y, z } of this.map?.lamps ?? []) total += x + y + z
    return total
  }
}
const scene = new Scene()
const world = new World(make(scene))
console.log(world.read())
scene.data.lamps![0]!.x++
console.log(world.read())
scene.data = {}
console.log(new World(make(scene)).read())
