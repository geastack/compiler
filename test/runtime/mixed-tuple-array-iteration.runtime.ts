//! expect: caphatONETWO,shirtcoatTHREEFOUR,shoebootXYZ uv,fog,light a2,b4
export {}
class Vec {
  constructor(public x: number) {}
}
const gear = (
  [
    ['cap', 'hat', ['one', 'two']],
    ['shirt', 'coat', ['three', 'four']],
    ['shoe', 'boot', ['x', 'y', 'z']]
  ] as const
).map(([part, name, on]) => part + name + on.map((k) => k.toUpperCase()).join(''))
const light = [
  ['uv', 2],
  ['fog', 3],
  ['light', 1]
] as const
const labels = light.map((entry) => entry[0])
const legs = (
  [
    ['a', new Vec(2), 0],
    ['b', new Vec(3), 1]
  ] as const
).map(([label, p, x]) => label + (p.x + x))
console.log(gear.join(','), labels.join(','), legs.join(','))
