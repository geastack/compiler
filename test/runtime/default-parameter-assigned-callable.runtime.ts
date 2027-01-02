//! expect: 7 11 8
function makeCounter(start: number) {
  const peek = () => start
  const advance = () => ++start
  return Object.assign(advance, { peek })
}
function select(counter = makeCounter(10)) {
  return () => counter()
}
function run() {
  const counter = makeCounter(6)
  const selected = select(counter)
  const other = select()
  selected()
  console.log(counter.peek(), other(), counter())
}
run()
