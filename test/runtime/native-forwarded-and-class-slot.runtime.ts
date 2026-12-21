//! expect: 2
//! expect: 4
//! expect: undefined 3
export {}
interface Extras {
  settings?: Record<string, number>
  fixture?: number
}
interface Param {
  userData?: Extras
}
class Material {
  userData: Extras
  constructor(p?: Param) {
    this.userData = {}
    if (p?.userData) this.userData = p.userData
  }
}
function set(m: Material, i?: number) {
  m.userData.fixture = i
}
const a = new Material()
const raw: {} = {}
const b = new Material({ userData: raw })
const alt: { settings?: Record<string, number> } = { settings: { b: 1 } }
const c = new Material({ userData: alt })
set(c, 2)
console.log(c.userData.fixture)
class Other {
  settings = { a: 1 }
  fixture = 3
}
const dict = new Other()
const d = new Material({ userData: dict })
set(d, 4)
console.log(d.userData.fixture)

set(b, 3)
console.log(a.userData.settings?.a, b.userData.fixture)
