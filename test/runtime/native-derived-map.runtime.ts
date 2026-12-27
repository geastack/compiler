//! expect: 12 4
export {}
interface Street {
  lots: number[]
  cells: Map<number, number>
  name: string
}
interface Slice {
  lots?: number[]
  cells?: Map<number, number>
}
interface Drop {
  map?: Slice
}
class Game {
  age = 0
}
class Town extends Game {
  declare map?: Street
  use(map: Street) {
    this.map = map
  }
}
function support<G extends Drop>(game: G) {
  console.log(game.map?.lots?.[0], game.map?.cells?.get(1))
}
function dropped<G extends Drop>() {
  return (game: G) => support(game)
}
const town = new Town()
town.use({ lots: [12], cells: new Map([[1, 4]]), name: 'town' })
const fire = dropped<Game & { map?: Street }>()
fire(town)
