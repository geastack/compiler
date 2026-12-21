// A dynamic object converted to a named record must address a declared
// unique-symbol field by its registered Symbol identity, not its description.
const requiredKey: unique symbol = Symbol('required')
const lookalikeKey: unique symbol = Symbol('required')

interface SymbolRecord {
  [requiredKey]: number
  label: string
}

const adopt = (value: any): SymbolRecord => value

const valid: any = { [requiredKey]: 42, label: 'valid' }
const converted = adopt(valid)
console.log('converted=' + converted[requiredKey] + ' ' + converted.label)
//! expect: converted=42 valid

// A different Symbol with the same description must not satisfy the required
// field check.
const lookalike: any = { [lookalikeKey]: 7, label: 'wrong-symbol' }
try {
  adopt(lookalike)
  console.log('lookalike=accepted')
} catch (error) {
  console.log('lookalike=rejected')
}
//! expect: lookalike=rejected

// An absent required symbol field must be rejected as well.
const missing: any = { label: 'missing' }
try {
  adopt(missing)
  console.log('missing=accepted')
} catch (error) {
  console.log('missing=rejected')
}
//! expect: missing=rejected
