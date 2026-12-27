// The static block hands `this` to a function that could construct it, so the
// constructor is kept; the registry only reads the name and nothing runs it.
//! expect: plugins JsonPlugin
//! expect: kind function

const names: string[] = []
const register = (kind: { name: string }): void => {
  names.push(kind.name)
}

class JsonPlugin {
  label: string = (console.log('init label'), 'json')
  constructor() {
    console.log('ctor ran', this.label)
  }
  static {
    register(this)
  }
}

console.log('plugins', names.join(','))
console.log('kind', typeof JsonPlugin)
