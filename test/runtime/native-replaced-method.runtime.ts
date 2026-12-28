//! expect: 4 2 50

export {}
function run() {
  let i = 1
  const obj = {
    value: 3,
    read(x: null, y: number) {
      return y + this.value
    }
  }
  function change(this: void) {
    obj.read = function (x: null, y: number) {
      return (y + this.value) * 10
    }
    return null
  }
  const first = obj.read(change(), i++)
  console.log(first, i, obj.read(null, i))
}
run()
