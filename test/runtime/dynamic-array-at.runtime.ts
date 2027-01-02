//! expect: 7 3 2
//! expect: 2 2 3
//! expect: undefined undefined undefined
//! expect: undefined true 0
//! expect: 24
//! expect: 12 true
export {}
const values = JSON.parse('[2, 3, 7]')
console.log(values.at(-1), values.at(-2), values.at(-3))
console.log(values.at(), values.at(NaN), values.at('1.9'))
console.log(values.at(-4), values.at(3), values.at(Infinity))
delete values[1]
values.push(0)
console.log(values.at(1), 'at' in values, values.at(-1.9))
const levels = JSON.parse('[{"width": 48}, {"width": 24}]')
console.log(levels.at(-1).width)
const holder = JSON.parse('{}')
const last = { width: 12 }
holder.levels = [{ width: 24 }, last]
console.log(holder.levels.at(-1).width, holder.levels.at(-1) === last)
