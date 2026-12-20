// A class root whose `toJSON` is known statically is written into a string,
// as its static type promises. When the method answers with no JSON form,
// node returns `undefined`; this runtime throws rather than write `null`.
const held: any[] = []
held.push({ a: new Date(0) })
held.push(undefined)
class Picks {
  at: number
  constructor(at: number) {
    this.at = at
  }
  toJSON(): any {
    return held[this.at]
  }
}
console.log('present=' + JSON.stringify(new Picks(0)))
try {
  console.log('absent=' + String(JSON.stringify(new Picks(1))))
} catch (error) {
  console.log('absent threw ' + (error as Error).name)
}

//! expect: present={"a":"1970-01-01T00:00:00.000Z"}
//! known-wrong: absent threw TypeError -- node prints absent=undefined; the typed root refuses at run time instead of writing null
