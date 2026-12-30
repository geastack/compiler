//! expect: any set label o1
//! expect: any map label o1
//! emitted-has: gea_readOwnField(

// The elements enter a collection of `any`, and are read back through a name
// chosen at run time, so both classes must keep their fields readable by name.
class Kept {
  id: number
  label: string
  constructor(id: number, label: string) {
    this.id = id
    this.label = label
  }
}
class Mapped {
  id: number
  label: string
  constructor(id: number, label: string) {
    this.id = id
    this.label = label
  }
}
const keys = ['id', 'label']
const kept: Kept[] = []
const mapped = new Map<number, Mapped>()
for (let i = 0; i < 2; i++) {
  kept.push(new Kept(i, 'o' + i))
  mapped.set(i, new Mapped(i, 'o' + i))
}
for (const item of new Set<any>(kept)) if (item[keys[0]!] === 1) console.log('any set label', item[keys[1]!])
for (const [id, item] of new Map<number, any>(mapped)) if (id === 1) console.log('any map label', item[keys[1]!])
