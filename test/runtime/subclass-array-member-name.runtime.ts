//! expect: 7
//! expect: 0
//! expect: 0
// Only the subclass declares this field. Its name also belongs to an Array method.
class Texture {
  id = 7
}
class Material {
  value = 2
}
class Mapped extends Material {
  map: Texture | null = new Texture()
}
type Surface = Material & { map?: Texture | null }
function inspect(material: Surface): void {
  console.log(material.map?.id ?? 0)
}
const mapped = new Mapped()
inspect(mapped)
mapped.map = null
inspect(mapped)
inspect(new Material())
export {}
