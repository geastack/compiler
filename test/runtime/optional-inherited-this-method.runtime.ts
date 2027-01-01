//! expect: 4 undefined
class Base {
  value = 3
  release(): this {
    this.value++
    return this
  }
}
class Boot extends Base {
  sole = 5
}
function drop(b: boolean) {
  let heel: Boot | undefined
  if (b) heel = new Boot()
  heel?.release()
  return heel
}
console.log(drop(true)?.value, drop(false)?.value)
