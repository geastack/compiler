// A rest parameter typed by a conditional over its class's type parameter
// (`P extends Input[] ? { [K in keyof P]: Input } : [{ [K in keyof P]: Input }]`,
// gea-threejs FunctionNode.call) distributes, at the default `P = Input[] |
// Named`, into `Input[] | [Named]`: an array arm beside a tuple arm. The
// binding kept that union as a tagged union of two array carriers while the
// ABI wrapped the whole union as one element, and projection refused the
// function. Both now read one array whose element is every arm's element.
class Leaf {
  constructor(public value: number) {}
}
type Input = Leaf | number
type Named = Record<string, Input>
type Args = Input[] | Named
type Call<P extends Args> = P extends Input[] ? { [K in keyof P]: Input } : [{ [K in keyof P]: Input }]
const valueOf = (input: Input): number => (typeof input === 'number' ? input : input.value)
class Fn<P extends Args = Args> {
  constructor(public name: string) {}
  call(...parameters: Call<P>): string {
    const parts: string[] = []
    for (const input of parameters) {
      if (typeof input === 'number' || input instanceof Leaf) parts.push(String(valueOf(input)))
      else return this.name + '{' + Object.keys(input).join('+') + '}'
    }
    return this.name + '(' + parts.join(',') + ')'
  }
}
const add = new Fn<[Input, Input]>('add')
const mix = new Fn<{ a: Input; b: Input }>('mix')
const plain = new Fn('any')
console.log(add.call(1, new Leaf(2)), mix.call({ a: 1, b: new Leaf(3) }), plain.call(4, new Leaf(5), 6))
console.log(plain.call({ x: 1, y: new Leaf(2) }))
export {}
//! expect: add(1,2) mix{a+b} any(4,5,6)
//! expect: any{x+y}
