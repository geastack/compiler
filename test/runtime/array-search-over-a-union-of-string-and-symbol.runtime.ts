//! expect: 1 2 -1 0
//! expect: -1 true false
const marker = Symbol('marker')
const other = Symbol('marker')
const names: (string | symbol)[] = ['a', marker, 'b', 'a']
console.log(names.indexOf(marker), names.indexOf('b'), names.indexOf(other), names.indexOf('a'))
const mixed: (string | number)[] = [NaN, '1', 1, 'x']
console.log(mixed.indexOf(NaN), mixed.includes(NaN), names.includes(other))
