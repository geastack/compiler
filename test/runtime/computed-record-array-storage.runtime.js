// @ts-nocheck

export {}

const registry = {}
const seen = new Set()

function register(name, dependencies) {
  registry[name] = dependencies
  for (name = 0; name < dependencies.length; name++) {
    seen.add(dependencies[name])
  }
}

function registerPair(name, dependencies) {
  register(name, dependencies)
  register(name + 'Capture', dependencies)
}

function registerOne(name, event) {
  registerPair(name, [event])
}

register('onMouseEnter', ['mouseover', 'mouseout'])
registerPair('onChange', 'change input'.split(' '))
const eventNames = ['focus', 'blur']
for (let index = 0; index < eventNames.length; index++) {
  const event = eventNames[index]
  registerOne('on' + event[0].toUpperCase() + event.slice(1), event.toLowerCase())
}
console.log(registry.hasOwnProperty('onFocusCapture'))
console.log(seen.size)
//! expect: true
//! expect: 6
