// `export *` of a module that re-exports a namespace import (`import * as Util
// from './util'; export { Util }`): the exported name resolves to the namespace
// module's SourceFile, which has no position to type, so the re-export failed
// its producer ("Cannot read properties of undefined (reading 'kind')", seen at
// gea-threejs Three.WebGPU.GPU.ts's `export * from './gpu/nodes/Nodes.js'`).
// The namespace object is typed at the name that re-exports it.
import { Util } from './_export-star-namespace-hub.js'
export * from './_export-star-namespace-hub.js'
console.log(Util.twice(4))
//! expect: 8
