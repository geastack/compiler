// An `import type` is erased, so the module that defines the class is never
// evaluated and the parameter decorator on its method never runs.
//! expect: x 1
//! emitted-lacks: marked
import type { Scaled } from './_parameter-decorated-class-module'

const p: Pick<Scaled, 'x'> = { x: 1 }
console.log('x', p.x)
