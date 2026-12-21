//! expect: true true true
//! expect: true true 3
//! expect: false true false
//! expect: true true 3

// A nested literal projects its required count into an optional field.
// Object.assign must update the index entries seen by both typed reads
// and subsequent copies through the original record.
export {}

interface Parameters {
  precision?: string
  count?: number
  [key: string]: string | number | boolean | null | undefined
}
interface Resolved extends Parameters {
  precision: string
  count: number
}
interface Options {
  parameters?: Parameters
}

function environment(): Parameters {
  return { count: 3 }
}

function lit(base: Parameters, count: number): { readonly vertex: string; readonly parameters: Parameters } {
  return { vertex: 'vertex', parameters: { ...base, ...environment(), count } }
}

function parameters(row: Parameters): Parameters {
  return row
}

const features: Readonly<Record<'normal' | 'map', Parameters>> = {
  normal: parameters({ normalMap: true, normalMapUv: 'uv', normalMapTangentSpace: true }),
  map: parameters({ map: true })
}

function options(names: ('normal' | 'map')[], lighting: boolean): Options {
  const base: Parameters = { ...environment(), map: true }
  let stated = base
  if (lighting) stated = lit(base, 3).parameters
  for (const feature of names) Object.assign(stated, features[feature])
  const result: Options = { parameters: stated }
  console.log(!!stated.normalMap, !!stated.map, !!Object.assign({}, stated).normalMap)
  if (!stated.normalMap) return { ...result, parameters: { ...stated, ...features.normal } }
  return result
}

function assemble(opts: Options) {
  const p: Resolved = { precision: 'highp', count: 0, ...(opts.parameters || {}) }
  console.log(!!p.normalMap, !!p.map, p.count)
}

assemble(options(['normal'], true))
assemble(options([], true))
