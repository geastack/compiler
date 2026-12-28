//! expect: ["nil","nil",5]

type Entry = { a?: () => { b: { c?: () => number } } }

function nestedCalls() {
  const absent: Entry = {}
  const partial: Entry = { a: () => ({ b: {} }) }
  const complete: Entry = { a: () => ({ b: { c: () => 5 } }) }
  return [absent.a?.().b.c?.() ?? 'nil', partial.a?.().b.c?.() ?? 'nil', complete.a?.().b.c?.() ?? 'nil']
}

console.log(JSON.stringify(nestedCalls()))
