//! expect: 8 0 0 none
//! expect: 8 0 0 none
//! expect: 8 5 4 arm
//! expect: 8 5 4 arm
//! expect: 8 -3 4 arm
//! expect: 8 -3 4 arm
//! expect: 8 0 0 none
//! expect: 8 0 0 none
//! expect: 8 11 4 none
//! expect: 8 11 4 none
//! expect: 8 true
// The same class goes through two different typed views of a dynamic property.
// Creating the narrower view before the first write must not snapshot absence.
export {}
class Vector {
  z = 4
}
interface FallContact {
  direction: Vector
  side: number
  zone?: string
  local?: Vector
}
interface Pose {
  hp: number
  recoil: number
  contact?: FallContact | null
}
interface Contact {
  side: number
  zone: 'leg' | 'arm'
  local: Vector
  direction: Vector
  position(v: Vector): Vector
}
class Resident {
  hp = 8
  recoil = 2
}
type Foe = Resident & { contact?: Contact | null; fallenContact?: Contact | null }
interface World {
  foes: Resident[]
}
class Game {
  foes = [new Resident()]
}
function resetContact(foe: Foe) {
  foe.contact = foe.fallenContact = null
}
function setContact(foe: Foe, hit: Contact) {
  foe.contact = hit
}
function pose(foe: Pose) {
  console.log(foe.hp, foe.contact?.side ?? 0, foe.contact?.direction.z ?? 0, foe.contact?.zone ?? 'none')
}
function tick(game: World) {
  const foe: Foe = game.foes[0]!
  pose(foe)
}
const world = new Game()
const first = world.foes[0]!
const held: Pose = first
tick(world)
resetContact(first)
tick(world)
const hit: Contact = {
  side: 5,
  direction: new Vector(),
  zone: 'arm',
  local: new Vector(),
  position(v) {
    return v
  }
}
setContact(first, hit)
tick(world)
pose(held)
hit.side = -3
tick(world)
pose(held)
resetContact(first)
tick(world)
pose(held)
held.contact = { side: 11, direction: new Vector() }
pose(held)
tick(world)
console.log(first.hp, Object.hasOwn(first, 'contact'))
