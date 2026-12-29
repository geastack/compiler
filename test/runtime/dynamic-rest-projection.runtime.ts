export {}
function run() {
  const forward: any = (fn: (this: void, ...args: any[]) => any, ...args: any[]) => fn(...args)
  let order = ''
  function mark(n: number) {
    order += n
    return n
  }
  const a = forward((x: string) => x, mark(1), mark(2))
  const b = forward(
    function (this: void, x: number, y: number) {
      return y
    },
    mark(3),
    'end',
    mark(4)
  )
  const c = forward((x: string) => x, 'text')
  console.log(a, typeof a, b, c, order)
}
run()
//! expect: 1 number end text 1234
