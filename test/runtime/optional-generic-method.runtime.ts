//! expect: 3
//! expect: 1
//! expect: 7

export {}

interface State {
  age: number
  session?: object
}
class Game {
  age = 3
}
class Stock {
  update<T extends State>(game: T): void {
    console.log(game.age)
  }
}
class Renderer {
  calls = 0
  data: { stock?: Stock } = {}
  next() {
    this.calls++
    return new Game()
  }
  render() {
    this.data.stock?.update(this.next())
  }
}
const renderer = new Renderer()
renderer.render()
renderer.data.stock = new Stock()
renderer.render()
console.log(renderer.calls)
function optional(stock?: Stock) {
  const game = new Game()
  game.age = 7
  stock?.update?.(game)
}
optional()
optional(new Stock())
