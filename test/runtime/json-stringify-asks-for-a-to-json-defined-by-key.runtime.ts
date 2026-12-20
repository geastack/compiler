// `Object.defineProperty` with a run-time key may install `toJSON`.
const key = ['to', 'JSON'].join('')
const target: any = { a: 1 }
Object.defineProperty(target, key, { value: () => 'defined' })
console.log(JSON.stringify([target]))

//! expect: ["defined"]
