export {}
const text = 'hello' as unknown as number
const num = 42 as unknown as boolean
const flag = true as unknown as string
console.log(`${text}|${num}|${flag}`)
//! expect: hello|42|true
