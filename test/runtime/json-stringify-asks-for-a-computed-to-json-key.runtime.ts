// The writer asks for `toJSON` in a program that never spells the name, when a
// key computed at run time may spell it.
const key = ['to', 'JSON'].join('')
const box: any = { a: 1 }
box[key] = () => 'computed'
console.log(JSON.stringify([box, { b: 2 }]))

//! expect: ["computed",{"b":2}]
