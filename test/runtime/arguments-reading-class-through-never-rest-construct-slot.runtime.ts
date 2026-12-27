//! expect: max(x,y)
//! expect: max(z,-)
//! expect: max(max(max(a,b),c),d)
//! expect: count bits(q,-) true

// A constructor that reads its own `arguments`, reached through a
// `new (...params: never[])` slot (a TSL node proxy): the slot hands over a
// run-time list, so the frame is every argument passed, whatever it holds,
// and `arguments.length` is the count that construction passed. Static reads
// (`Pick.MAX`), `instanceof` and a subclass that writes its own constructor
// do not hand the constructor on.
class Node {
  label = ''
}
class Leaf extends Node {
  constructor(label: string) {
    super()
    this.label = label
  }
}
interface ProxyNodeClass<N extends Node> {
  new (...params: never[]): N
}
function construct<N extends Node>(NodeClass: ProxyNodeClass<N>, params: unknown[]): N {
  return new NodeClass(...(params as never[]))
}
class Pick extends Node {
  static MAX = 'max'
  static MIN = 'min'
  constructor(method: string, a: Node, b: Node | null = null) {
    super()
    if ((method === Pick.MAX || method === Pick.MIN) && arguments.length > 3) {
      let op = new Pick(method, a, b)
      for (let i = 3; i < arguments.length - 1; i++) op = new Pick(method, op, arguments[i] as Node)
      a = op
      b = arguments[arguments.length - 1] as Node
    }
    this.label = method + '(' + a.label + ',' + (b === null ? '-' : b.label) + ')'
  }
}
class Count extends Pick {
  constructor(method: string, a: Node) {
    super(method, a)
    this.label = 'count ' + this.label
  }
}
const proxy =
  <N extends Node>(NodeClass: ProxyNodeClass<N>, scope: string) =>
  (...params: Node[]): N =>
    construct(NodeClass, [scope, ...params])
const pick = proxy(Pick, Pick.MAX)
console.log(pick(new Leaf('x'), new Leaf('y')).label)
console.log(pick(new Leaf('z')).label)
console.log(pick(new Leaf('a'), new Leaf('b'), new Leaf('c'), new Leaf('d')).label)
const made: Node = new Count('bits', new Leaf('q'))
console.log(made.label, made instanceof Pick)
export {}
