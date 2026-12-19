//! expect: pair 7 4 2
//! expect: counted 1 2 2 3
//! expect: folded max(max(max(a,b),c),d) min(a,b) min(e,f)
//! emitted-has: gea::Ref<gea::ArrayObject<gea::Optional<double>>> gea_arg_2
//! emitted-lacks: gea::ArrayObject<gea::Value>

// `arguments` in a TypeScript function is the list its caller passed, before
// any default applies: its length counts an explicit `undefined` and not an
// omitted optional parameter, and positions past the declared parameters
// are the extra arguments themselves.
class Pair {
  last: number
  count: number
  constructor(first: number, second: number = 0) {
    this.count = arguments.length
    this.last = arguments.length > 1 ? second : first
  }
}
console.log('pair', new Pair(1, 7).last, new Pair(4).last, new Pair(5, undefined).count)

function counted(first: number, second?: number): number {
  return second === undefined ? arguments.length : arguments.length + 1
}
console.log('counted', counted(1), counted(1, undefined), counted(1, 1) - 1, counted(2, 2))

class Label {
  constructor(readonly text: string) {}
}

// The max/min fold of a node library: extra inputs past the declared ones
// fold into nested two-input nodes.
class Fold extends Label {
  constructor(method: string, a: Label, b: Label | null = null) {
    if (arguments.length > 3) {
      let folded = new Fold(method, a, b)
      for (let i = 3; i < arguments.length - 1; i++) folded = new Fold(method, folded, arguments[i] as Label)
      a = folded
      b = arguments[arguments.length - 1] as Label
    }
    super(method + '(' + a.text + (b === null ? '' : ',' + b.text) + ')')
  }
}
const at = (text: string): Label => new Label(text)
// @ts-expect-error -- extra arguments past the declared ones, as a proxy forwarding a spread passes them
const folded = new Fold('max', at('a'), at('b'), at('c'), at('d'))
console.log('folded', folded.text, new Fold('min', at('a'), at('b')).text, new Fold('min', at('e'), at('f')).text)
export {}
