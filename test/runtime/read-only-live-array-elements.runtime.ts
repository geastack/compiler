//! expect: 6
//! expect: 4
interface Counter {
  n: number
}
class Pool {
  actors = [{ n: 1, extra: 11 }]
  add() {
    this.actors.push({ n: 2, extra: 22 })
  }
  go() {
    console.log(read(this.actors, this))
    console.log(this.actors[0]!.n)
  }
}
function read(xs: readonly Counter[], pool: Pool) {
  pool.add()
  xs[0]!.n = 4
  let total = 0
  for (const x of xs) total += x.n
  return total
}
new Pool().go()
