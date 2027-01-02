//! expect: 1
//! expect: 2 3 true
class Rig {
  x = 1
}
class Held<T> {
  choose(things: (readonly [T, number])[]) {
    things.push([things[0]![0], 3])
    return things[0]![0]
  }
}
const near: [Rig, number][] = []
near.push([new Rig(), 1])
console.log(new Held<Rig>().choose(near).x)
console.log(near.length, near[1]![1], near[1]![0] === near[0]![0])
