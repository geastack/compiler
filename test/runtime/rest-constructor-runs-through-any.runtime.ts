//! expect: 2 x
//! expect: 0 undefined
//! expect: 3 y
//! expect: 2 0 3

class Packed {
  n: number
  constructor(...args: any[]) {
    this.n = args.length
    console.log(args.length, String(args[0]))
  }
}
const through = (value: any): any => value
const Alias: any = Packed
const holder: any = { Packed }
console.log(new (through(Packed))('x', { q: 1 }).n, new Alias().n, new holder.Packed('y', 2, 3).n)
