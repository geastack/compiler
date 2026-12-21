export {}
class Material {
  id = 42
}
class Texture {
  label = 'texture'
}
type Dependency = Material | Texture | null
type Stored = Material | Promise<Material> | Promise<Texture> | Promise<Dependency> | Promise<Material[]> | null | undefined
async function absent(): Promise<Dependency> {
  return null
}
class Cache {
  get(key: 'cached'): Material
  get(key: 'async', index: number): Promise<Dependency>
  get(key: string, index = 0): Stored {
    if (key === 'cached') return new Material()
    if (index === 0) return Promise.resolve(new Material())
    if (index === 1) return Promise.resolve(new Texture())
    if (index === 2) return absent()
    return Promise.reject<Dependency>(new Error('failed'))
  }
}
async function check() {
  const cache = new Cache()
  const fetch = (index: number) => cache.get('async', index)
  console.log(cache.get('cached').id)
  const values = await Promise.all([0, 1, 2].map(fetch))
  const a = values[0]
  const b = values[1]
  console.log(a instanceof Material && a.id, b instanceof Texture && b.label, values[2] === null)
  try {
    await fetch(3)
  } catch (reason) {
    console.log(reason instanceof Error && reason.message)
  }
}
void check()
//! expect: 42
//! expect: 42 texture true
//! expect: failed
