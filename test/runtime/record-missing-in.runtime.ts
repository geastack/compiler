//! expect: false true false false true
export {}
const obj = { existingKey: 1 }
console.log('key' in obj, 'existingKey' in obj, 0 in obj, 9 in obj, 'toString' in obj)
