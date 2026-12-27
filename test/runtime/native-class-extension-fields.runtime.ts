//! expect: reset 4
//! expect: draw true 19 1
//! expect: true
//! expect: draw false 7 1
//! expect: false
//! expect: dispose true
//! expect: disposed false
//! expect: true
//! expect: 1 true false
//! expect: draw true 5 1
// A class viewed through an interface with optional extensions still owns
// its inherited fields. A captured method and a later view must see writes
// through the first view, including writes that shadow prototype methods.
export {}
class Pass {
  renderToScreen = false
  dispose() {
    console.log('disposed', this.renderToScreen)
  }
  render(data: number, x = 1) {
    console.log('base', this.renderToScreen, data, x)
  }
}
class ShaderPass extends Pass {
  override render(data: number, x = 1) {
    console.log('draw', this.renderToScreen, data, x)
  }
}
interface FilmPass extends ShaderPass {
  measure?: () => void
  exposure?: number
  meter?: { active: boolean }
  shot?: number
  optics?: ((data: number) => number | null) | null
}
function film(original: ShaderPass): FilmPass {
  const pass: FilmPass = original
  pass.measure = () => {
    pass.exposure = 1
  }
  pass.meter = { active: true }
  const dispose = pass.dispose.bind(pass)
  pass.dispose = () => {
    console.log('dispose', pass.meter?.active)
    dispose()
  }
  const draw = pass.render.bind(pass)
  pass.render = (data, ...args) => draw((pass.optics?.(data) ?? data) + (pass.exposure ?? 0), ...args)
  return pass
}
class Presentation {
  declare film: FilmPass
  constructor(value: FilmPass) {
    this.film = value
  }
  present(enabled: boolean) {
    const { film } = this
    film.measure?.()
    film.renderToScreen = enabled
    film.render(6)
  }
}
function reset(pass: Pass) {
  pass.render = (data) => console.log('reset', data)
}
// This separate instance requires a physical override slot on the base.
const separate = new ShaderPass()
reset(separate)
separate.render(4)
const original = new ShaderPass()
const p = new Presentation(film(original))
p.film.optics = (value) => value * 3
p.present(true)
console.log(original.renderToScreen)
p.film.optics = null
p.present(false)
console.log(original.renderToScreen)
p.film.dispose()
original.renderToScreen = true
console.log(p.film.renderToScreen)
const another: FilmPass = original
console.log(another.exposure, Object.hasOwn(original, 'measure'), Object.hasOwn(original, 'shot'))
original.render(4)

// A data-only projection can describe a smaller shape for an optional
// property. Reading a nullable contact must not try to reinterpret another
// view's native record slot as its own.
//! expect: 8 0
//! expect: 8 5
class Resident {
  hp = 8
}
interface Contact {
  side: number
  direction: number
}
interface Pose {
  hp: number
  contact?: { side: number } | null
}
function resetContact(foe: Resident & { contact?: Contact | null }) {
  foe.contact = null
}
function setContact(foe: Resident & { contact?: Contact | null }) {
  foe.contact = { side: 5, direction: 12 }
}
function pose(foe: Pose) {
  console.log(foe.hp, foe.contact?.side ?? 0)
}
const resident = new Resident()
resetContact(resident)
pose(resident)
setContact(resident)
pose(resident)

// Discovering a write to the extension key must not remove the method
// override route. The bound original still reads the class receiver.
//! expect: extension 1
//! expect: normal true
//! expect: true
class Base {
  enabled = false
  fire() {
    console.log('normal', this.enabled)
  }
}
interface Extended extends Base {
  exposure?: number
}
function setExposure(base: Base & { exposure?: number }) {
  base.exposure = 1
}
function setup(base: Base): Extended {
  const pass: Extended = base
  const fire = pass.fire.bind(pass)
  pass.fire = () => {
    console.log('extension', pass.exposure)
    fire()
  }
  return pass
}
const base = new Base()
const pass = setup(base)
setExposure(base)
pass.enabled = true
pass.fire()
console.log(base.enabled)
