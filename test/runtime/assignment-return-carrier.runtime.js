// @ts-nocheck

export {}

const cache = { width: 0 }

function persist(value) {
  return (cache.width = value.width)
}

console.log('return', persist({ width: 5 }))
console.log('saved', cache.width)
//! emitted-has: double gea_body_fn_decl_
//! emitted-lacks: gea::Value gea_body_fn_decl_
//! expect: return 5
//! expect: saved 5

const prefixes = { focus: { standard: 'focusin', prefixed: 'webkitFocusIn' } }
const events = {}

function registerEvent(name) {
  if (events[name]) return events[name]
  if (!prefixes[name]) return name
  const names = prefixes[name]
  for (const key in names) {
    if (names.hasOwnProperty(key) && key === 'standard') return (events[name] = names[key])
  }
  return name
}

console.log(registerEvent('focus'))
console.log(registerEvent('focus'))
//! expect: focusin
//! expect: focusin

function cachedEvent(name) {
  if (events[name]) return events[name]
  return 'uncached'
}

console.log(cachedEvent('focus'))
//! emitted-has: std::string gea_body_fn_decl_
//! expect: focusin

function clearCachedEvent(name) {
  if (events[name]) {
    events[name] = undefined
    return events[name]
  }
  return 'uncached'
}

console.log(clearCachedEvent('focus') === undefined)
//! expect: true
