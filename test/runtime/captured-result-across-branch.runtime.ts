//! expect: live
//! expect: live
//! expect: empty
//! expect: live true true true
//! emitted-lacks: unreachableValue
class Item {
  label = 'live'
}
class Empty {
  label = 'empty'
  count = 0
}
function record(run: () => void): () => Empty {
  return () => {
    run()
    return new Empty()
  }
}
function observe(item: Item): void {
  console.log(item.label)
}
function invoke(body: () => Item | void): Item | Empty {
  let result: Item | void = undefined
  const empty = record(() => {
    result = body()
  })()
  if (empty.count !== 0 || result === undefined) return empty
  if (empty.count === 0) empty.count++
  observe(result)
  return result
}
console.log(invoke(() => new Item()).label)
console.log(invoke(() => {}).label)

// A write on one path must restore the possibility of absence. Both the
// direct assignment and the callback's assignment can reach the last test.
function changed(route: number): Item | undefined {
  let result: Item | undefined = undefined
  function set(): void {
    result = new Item()
  }
  function clear(): void {
    result = undefined
  }
  set()
  if (result === undefined) return undefined
  if (route === 1) clear()
  else if (route === 2) result = undefined
  for (let iteration = 3; iteration <= route; iteration++) clear()
  if (result === undefined) return undefined
  return result
}
console.log(changed(0)?.label, changed(1) === undefined, changed(2) === undefined, changed(3) === undefined)
export {}
