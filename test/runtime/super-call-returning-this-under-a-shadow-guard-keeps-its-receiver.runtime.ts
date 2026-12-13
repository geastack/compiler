//! expect: chain=3,4,7
//! expect: shadowed=own
export {}

class Base {
  x = 0
  copy(source: Base): this {
    this.x = source.x
    return this
  }
}

class Derived extends Base {
  y = 0
  copy(source: Derived): this {
    super.copy(source)
    this.y = source.y
    return this
  }
}

function patch(target: any, key: string): void {
  target[key] = function (): string {
    return 'own'
  }
}

const a = new Derived()
a.x = 3
a.y = 4
const b = new Derived()
b.x = 7
const out = new Derived().copy(a).copy(b).copy(a)
out.x = out.x + b.x - a.x
console.log('chain=' + [a.x, out.y, out.x].join(','))
const other: any = new Derived()
patch(other, 'copy')
console.log('shadowed=' + other.copy(a))
