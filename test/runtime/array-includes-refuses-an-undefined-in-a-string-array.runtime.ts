//! expect-abort
//! expect: plain=false
//! expect: Array.prototype.includes reached the hole at index 0

// An invalid escape leaves a template's cooked string undefined. Its cell still
// holds '', so includes('') must refuse there rather than compare the cell.
const tag = (strings: TemplateStringsArray, ...values: number[]): TemplateStringsArray => strings
const plain = tag`a${1}b`
console.log('plain=' + plain.includes(''))
const cooked = tag`\unicode${1}b`
console.log('cooked=' + cooked.includes(''))
