// `Reflect.set` with a run-time key may install `toJSON`.
const key = ['to', 'JSON'].join('')
const target: any = { a: 1 }
Reflect.set(target, key, () => 'reflected')
console.log(JSON.stringify({ t: target }))

//! expect: {"t":"reflected"}
