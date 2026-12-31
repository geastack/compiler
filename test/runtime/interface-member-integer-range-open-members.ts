// Answers that arrive after or beside the first literal, one interface each so
// that no case hides another: a computed key, a getter that returns the
// callable, a rewrite through an alias, and an own method on a class instance.
interface Computed {
  count(): number
}
interface Behind {
  size(): number
}
interface Aliased {
  total(): number
}
interface Shadowed {
  width(): number
}

const half = (): number => 0.5

const computed: Computed = { count: () => 1 }
const keys: (keyof Computed)[] = ['count']
const beforeComputed = computed.count() + 1
for (const key of keys) computed[key] = half

let behind: Behind = { size: () => 1 }
const beforeBehind = behind.size() + 1
behind = {
  get size() {
    return half
  }
}

const aliased: Aliased = { total: () => 1 }
const alias = aliased
const beforeAliased = aliased.total() + 1
alias.total = half

class Box {
  width(): number {
    return 2
  }
}
const box = new Box()
let shadowed: Shadowed = { width: () => 1 }
const beforeShadowed = shadowed.width() + 1
box.width = half
shadowed = box

console.log(beforeComputed, beforeBehind, beforeAliased, beforeShadowed)
console.log(computed.count() + 1, behind.size() + 1, aliased.total() + 1, shadowed.width() + 1)
//! expect: 2 2 2 2
//! expect: 1.5 1.5 1.5 1.5
//! emitted-lacks: gea::requireIntegralCallResult(
