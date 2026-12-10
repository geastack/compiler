// An `import type` is erased, so the module that defines the decorated class
// is never evaluated and its decorator never runs.
//! expect: x 1
//! emitted-lacks: tagged
import type { Unused } from './_decorated-class-module'

const p: Unused = { x: 1 }
console.log('x', p.x)
