//! expect: true false
export {}
class Base {
  visible = true
}
class Detail extends Base {
  rank = 1
}
interface Item {
  child: Base
}
function select(invert: boolean) {
  return {
    show(items: readonly Item[]) {
      return items.some((it) => it.child.visible) !== invert
    }
  }
}
const choices = new Map<number, typeof select>()
choices.set(0, select)
class Display {
  declare view: ReturnType<typeof select>
  items: { child: Detail; execute(): void }[] = []
  constructor() {
    this.view = choices.get(0)!(false)
    this.items.push({ child: new Detail(), execute() {} })
  }
  draw() {
    return this.view.show(this.items)
  }
}
const screen = new Display()
const first = screen.draw()
screen.items[0]!.child.visible = false
console.log(first, screen.draw())
