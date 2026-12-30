//! expect: any parameter 2
//! expect: chosen field o2
//! expect: loop field o1
//! emitted-has: gea_readOwnField(

// Each callback or loop here reads a field through a name chosen at run time,
// so the element classes must keep their fields readable by name.
class Boxed {
  id: number
  label: string
  constructor(id: number, label: string) {
    this.id = id
    this.label = label
  }
}
class Looked {
  id: number
  label: string
  constructor(id: number, label: string) {
    this.id = id
    this.label = label
  }
}
class Stepped {
  id: number
  label: string
  constructor(id: number, label: string) {
    this.id = id
    this.label = label
  }
}
const keys = ['id', 'label']
const boxed: Boxed[] = []
const looked: Looked[] = []
const stepped = new Map<number, Stepped>()
for (let i = 0; i < 4; i++) {
  boxed.push(new Boxed(i, 'o' + i))
  looked.push(new Looked(i, 'o' + i))
  stepped.set(i, new Stepped(i, 'o' + i))
}

console.log('any parameter', boxed.filter((item: any) => item[keys[0]!] > 1).length)
const found = looked.find((item) => (item as any)[keys[1]!] === 'o2')
console.log('chosen field', found === undefined ? 'none' : found.label)
for (const item of stepped.values()) {
  const open: any = item
  if (open[keys[0]!] === 1) console.log('loop field', open[keys[1]!])
}
