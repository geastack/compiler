//! expect: 1
//! expect: 2
class Rig {
  x = 1
}
interface Actor {
  rig: Rig
}
class Game {
  actors = [{ rig: new Rig(), extra: 11 }]
  go() {
    const get = read(this.actors)
    console.log(get())
    this.actors.push({ rig: new Rig(), extra: 9 })
    console.log(get())
  }
}
function read(xs: readonly Actor[]) {
  return () => {
    let n = 0
    for (const x of xs) n += x.rig.x
    return n
  }
}
new Game().go()
