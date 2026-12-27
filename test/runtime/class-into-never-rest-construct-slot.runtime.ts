//! expect: max(x,y)
//! expect: max(z,-)
//! expect: leaf w

// `new (...params: never[]) => N` is TypeScript's spelling of "a constructor of
// N, whatever it takes": no argument is assignable to `never`, so a caller can
// only reach it through a cast, and the classes it holds take differing
// parameters. A TSL-style node proxy forwards an argument list it built at run
// time, so each class receives its own parameters from that list as it is unpacked.
class Node {
  label: string
  constructor(label: string) {
    this.label = label
  }
}

interface ProxyNodeClass<N extends Node> {
  new (...params: never[]): N
}

function construct<N extends Node>(NodeClass: ProxyNodeClass<N>, params: unknown[]): N {
  return new NodeClass(...(params as never[]))
}

class Leaf extends Node {
  constructor(value: string) {
    super('leaf ' + value)
  }
}

class Pick extends Node {
  constructor(method: string, a: Node, b: Node | null = null) {
    super(method + '(' + a.label + ',' + (b === null ? '-' : b.label) + ')')
  }
}

const proxy =
  <N extends Node>(NodeClass: ProxyNodeClass<N>, scope: string) =>
  (...params: Node[]): N =>
    construct(NodeClass, [scope, ...params])
const pick = proxy(Pick, 'max')
console.log(pick(new Node('x'), new Node('y')).label)
console.log(pick(new Node('z')).label)
console.log(construct(Leaf, ['w']).label)
export {}
