//! expect: [ null, 's' ] true
//! expect: [1,null] true
//! expect: [ [ 1, null ] ]
//! expect: true true,false
//! expect: 3 true

const pick = (present: boolean): string | null => (present ? 's' : null)
const strings: any = [pick(false), pick(true)]
console.log(strings, strings[0] === null)
const mixed: any = [1, pick(false)]
console.log(JSON.stringify(mixed), mixed[1] === null)
const typed: (number | null)[] = [1, null]
const sink = (...values: any[]): any[] => values
console.log(sink(typed))
const nested: any = { rows: [pick(false)] }
console.log(nested.rows[0] === null, strings.map((value: any) => value === null).join())
mixed.push('q')
console.log(mixed.length, mixed[1] === null)
