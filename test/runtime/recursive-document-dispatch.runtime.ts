//! expect: 7
//! expect: 8
//! expect: -1
export {}
type Property = string | number | boolean | Property[] | Bag | undefined
interface Bag {
  [name: string]: Property
}
class Surface {
  defines: Bag = {}
}
class Empty {
  unrelated = 0
}
function detect(material: object): number {
  const holder = JSON.parse('{}')
  holder.input = material
  const d = holder.input.defines as Record<string, unknown> | undefined
  if (d?.COAT === undefined) return -1
  const strength = Number(d.STRENGTH)
  d.STRENGTH = strength + 1
  return strength
}
function inspect(material: Surface | Empty) {
  return detect(material)
}
const surface = new Surface()
surface.defines.COAT = true
surface.defines.STRENGTH = 7
console.log(inspect(surface))
console.log(surface.defines.STRENGTH)
console.log(inspect(new Surface()))
