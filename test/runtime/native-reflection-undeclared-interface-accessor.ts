//! expect: title first!
//! expect: written second! second
//! expect: derived <third>
//! expect: literal plain
//! emitted-lacks: return false; gea_out =

// The interface states a field; the class backs it with a getter and a setter.
// Reading or writing it through the interface runs those bodies on the
// instance, so no field of the class is reached by name.
class Entry {
  label: string
  constructor(label: string) {
    this.label = label
  }
}
interface Titled {
  title: string
  size(): number
}
class Page {
  entry: Entry
  constructor(label: string) {
    this.entry = new Entry(label)
  }
  get title(): string {
    return this.entry.label + '!'
  }
  set title(value: string) {
    this.entry.label = value
  }
  size(): number {
    return this.entry.label.length
  }
}
class Framed extends Page {
  get title(): string {
    return '<' + this.entry.label + '>'
  }
  set title(value: string) {
    this.entry.label = value
  }
}
class Shelf {
  shown: Titled
  constructor(shown: Titled) {
    this.shown = shown
  }
}
const page = new Page('first')
const shelf = new Shelf(page)
console.log('title', shelf.shown.title)
shelf.shown.title = 'second'
console.log('written', shelf.shown.title, page.entry.label)
shelf.shown = new Framed('third')
console.log('derived', shelf.shown.title)
const plain = ['plain']
shelf.shown = { title: 'plain', size: () => plain.length }
console.log('literal', shelf.shown.title)
