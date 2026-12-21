export {}
class Texture {
  width = 8
}
class Mesh {
  count = 3
}
function image(enabled: boolean): Promise<Texture> | null {
  return enabled ? Promise.resolve(new Texture()) : null
}
async function tuple(enabled: boolean) {
  const values = await Promise.all([Promise.resolve(new Mesh()), Promise.resolve(new Texture()), image(enabled)])
  console.log(values[0].count, values[1].width, values[2]?.width)
}
async function settle() {
  const mesh = new Mesh()
  const texture = new Texture()
  const values: Array<Mesh | Promise<Mesh> | Promise<Texture> | null> = [
    Promise.resolve(0).then<Texture>(() => texture),
    null,
    mesh,
    Promise.resolve(mesh)
  ]
  const resolved = await Promise.all(values)
  console.log(resolved.length, resolved[0] === texture, resolved[1] === null, resolved[2] === mesh, resolved[3] === mesh)
  const nested: Array<Promise<Texture | Mesh> | null> = [null, Promise.resolve(texture), Promise.resolve(mesh)]
  const typed = await Promise.all(nested)
  console.log(typed[0] === null, typed[1] === texture, typed[2] === mesh)
  const empty: Array<Texture | Mesh | null> = []
  console.log((await Promise.all(empty)).length)
  const order: string[] = []
  const immediate: Array<number | Promise<string>> = [42, Promise.resolve('ready')]
  const all = Promise.all(immediate).then(() => {
    order.push('all')
  })
  await Promise.resolve()
    .then(() => {})
    .then(() => {
      order.push('tick')
    })
  await all
  console.log(order.join(','))
  const slow = Promise.resolve(0).then((): number => {
    throw new Error('later')
  })
  const failed: Array<Promise<number> | Promise<string>> = [slow, Promise.reject<string>(new Error('first'))]
  try {
    await Promise.all(failed)
  } catch (reason) {
    console.log(reason instanceof Error ? reason.message : 'wrong')
  }
}
async function check() {
  await tuple(true)
  await tuple(false)
  await settle()
}
void check()
//! expect: 3 8 8
//! expect: 3 8 undefined
//! expect: 4 true true true true
//! expect: true true true
//! expect: 0
//! expect: all,tick
//! expect: first
