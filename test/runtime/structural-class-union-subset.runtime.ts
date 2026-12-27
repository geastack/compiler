// A resident reaches the smaller union through its live Point view.
interface Point {
  x: number
  z: number
}
class Resident {
  x = 1
  z = 2
  id = 5
}
class Town {
  x = 0
  z = 0
  resolve(p: Point | Town) {
    p.x += p.z
    console.log(p === this, p.x)
  }
  slide(p: Point | Town | Resident) {
    p.z++
    this.resolve(p)
  }
}
const town = new Town()
const resident = new Resident()
const point: Point = { x: 4, z: 5 }
town.slide(resident)
town.slide(town)
town.slide(point)
town.resolve(point)
console.log(resident.x, town.x, point.x)

//! expect: false 4
//! expect: true 1
//! expect: false 10
//! expect: false 16
//! expect: 4 1 16
