// A Date answers `toJSON` from its prototype, so a program that holds one
// behind `any` asks every object.
const items: any[] = []
items.push(new Date(0))
items.push(JSON.parse('{"n":1}'))
console.log(JSON.stringify(items))

//! expect: ["1970-01-01T00:00:00.000Z",{"n":1}]
