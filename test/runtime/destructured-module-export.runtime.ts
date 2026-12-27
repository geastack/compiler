//! expect: 2 5 5
//! expect: 40 7
import { api } from './_destructured-module-barrel.js'
import * as direct from './_destructured-module-export.js'

// Each extraction takes a snapshot of the exported binding. The local
// alias of revision keeps its original value after the exported call.
const { revision: before, advance } = api
const result = advance(3)
const { revision: after } = direct
console.log(before, result, after)

// An object of the exact same type still reads its own properties.
const local: typeof direct = { revision: 40, advance: (value: number) => value + 4 }
const { revision, advance: other } = local
console.log(revision, other(3))
