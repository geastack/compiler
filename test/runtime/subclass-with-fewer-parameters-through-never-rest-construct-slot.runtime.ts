//! expect: max(x,y)
//! expect: count bits(q,-)

// A base class and a subclass declaring fewer parameters, both handed to one
// `new (...params: never[])` slot: the family's convention is the base's, and
// the subclass takes only the leading arguments the list holds, as ECMA-262
// hands a function only the arguments it names.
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
  constructor(method: string, a: Node, b: Node | null = null) {
    super()
    this.label = method + '(' + a.label + ',' + (b === null ? '-' : b.label) + ')'
  }
}
class Count extends Pick {
  constructor(method: string, a: Node) {
    super(method, a)
    this.label = 'count ' + this.label
  }
}
function proxy<N extends Node>(NodeClass: ProxyNodeClass<N>, scope: string) {
  return (...params: Node[]): N => construct(NodeClass, [scope, ...params])
}
const pick = proxy(Pick, 'max')
const count = proxy(Count, 'bits')
console.log(pick(new Leaf('x'), new Leaf('y')).label)
console.log(count(new Leaf('q')).label)
export {}
