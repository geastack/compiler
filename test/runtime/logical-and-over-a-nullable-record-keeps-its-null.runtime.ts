//! expect: root-null=true
//! expect: root-absent=true
//! expect: root-present=scene
//! expect: openings-null=0
//! expect: openings-absent=0
//! expect: openings-present=2
//! expect: label-null=null
//! expect: label-absent=undefined
//! expect: label-present=on
// `holder.state && holder.state.field` where `state` is a record typed
// `State | null` and `field` is optional. A shared record's null is its empty
// handle (`representation/optional.ts`'s `nullableHandle`), so the left is a
// bare reference with no wrapper around it -- and on the edge where it tested
// falsy it is that null, which the merge's own `null` arm holds, exactly as a
// shared class instance's empty handle lands there. The result keeps `null`
// apart from the absent field's `undefined`.

export {}

class Node3 {
  name = 'scene'
}

class Opening {
  constructor(public width: number) {}
}

interface State {
  root?: Node3
  openings?: Opening[]
  label?: string
  boxes: Opening[]
}

interface Holder {
  state: State | null
}

const holder: Holder = { state: null }

const rootOf = (): Node3 | null => {
  const root = holder.state && holder.state.root
  if (!root) return null
  return root
}

const openingCount = (): number => {
  const openings = (holder.state && holder.state.openings) || []
  return openings.length
}

const labelOf = (): string => {
  const label = holder.state && holder.state.label
  return label === null ? 'null' : label === undefined ? 'undefined' : label
}

console.log(`root-null=${rootOf() === null}`)
console.log(`openings-null=${openingCount()}`)
console.log(`label-null=${labelOf()}`)
holder.state = { boxes: [] }
console.log(`root-absent=${rootOf() === null}`)
console.log(`openings-absent=${openingCount()}`)
console.log(`label-absent=${labelOf()}`)
holder.state = { root: new Node3(), openings: [new Opening(1), new Opening(2)], label: 'on', boxes: [] }
console.log(`root-present=${rootOf()?.name}`)
console.log(`openings-present=${openingCount()}`)
console.log(`label-present=${labelOf()}`)
