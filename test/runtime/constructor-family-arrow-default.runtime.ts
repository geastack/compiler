//! expect: max(x,y)
//! expect: count bits(q,-)
class Expr {
  label = ''
}
class Leaf extends Expr {
  constructor(label: string) {
    super()
    this.label = label
  }
}
interface Factory<N extends Expr> {
  new (...params: never[]): N
}
function construct<N extends Expr>(Kind: Factory<N>, params: unknown[]): N {
  return new Kind(...(params as never[]))
}
class Pair extends Expr {
  constructor(method: string, a: Expr, b: Expr | null = null) {
    super()
    this.label = method + '(' + a.label + ',' + (b === null ? '-' : b.label) + ')'
  }
}
class Count extends Pair {
  constructor(method: string, a: Expr) {
    super(method, a)
    this.label = 'count ' + this.label
  }
}
// Both classes flow through the same captured constructor parameter. The
// subclass's super call omits b, but its sibling invocation supplies b.
const proxy =
  <N extends Expr>(Kind: Factory<N>, method: string) =>
  (...params: Expr[]): N =>
    construct(Kind, [method, ...params])
const pick = proxy(Pair, 'max')
const count = proxy(Count, 'bits')
console.log(pick(new Leaf('x'), new Leaf('y')).label)
console.log(count(new Leaf('q')).label)
export {}
