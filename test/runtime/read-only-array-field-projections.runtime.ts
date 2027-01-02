//! expect: 2 3
//! expect: 3
//! expect: 1,2
class Resident {
  x = 2
  other = 1
}
class Street {
  actors = [new Resident()]
  values = [1, 2]
}
interface Actor {
  x: number
}
interface Scene {
  actors?: readonly Actor[]
}
function update(scene: Scene) {
  const current = (scene.actors ?? [])[0]!
  const initial = current.x
  current.x++
  console.log(initial, current.x)
}
function position(scene: { actors: readonly Actor[] }) {
  return scene.actors[0]!.x
}
const street = new Street()
update(street)
console.log(position(street))
function text(v: readonly (string | number)[]) {
  return v.join(',')
}
console.log(text(street.values))
