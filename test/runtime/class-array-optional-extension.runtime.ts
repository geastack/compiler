//! expect: 7 3
export {}
class Outlaw {
  x = 2
  z = 1
  hp = 1
  defeated = false
  scale = 2
}
class Town {
  foes = [new Outlaw()]
}
interface Passer {
  x: number
  z: number
  hp: number
  scale?: number
  defeated?: boolean
  lies?: { x: number; z: number; hx: number; hz: number } | null
}
interface Street {
  foes?: readonly Passer[]
}
function read(town: Street) {
  const ref = (town.foes ?? [])[0]!
  ref.x = 3
  return ref.lies?.x ?? ref.x
}
function update(p: { x: number; lies?: { x: number; z: number; hx: number; hz: number } | null }) {
  p.lies = { x: 7, z: 3, hx: 4, hz: 5 }
}
const t = new Town()
update(t.foes[0]!)
console.log(read(t), t.foes[0]!.x)
