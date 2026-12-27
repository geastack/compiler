// A null or undefined replacer leaves JSON.stringify the one-argument
// document (ECMA-262 25.5.2 step 4), and a top-level value whose toJSON
// returns undefined has no document at all (25.5.2.1): the call returns
// undefined, with or without a gap, never the text "null". Expected lines are
// node's output.
class Gone {
  toJSON(): any {
    return undefined
  }
}
const gone: any = new Gone()
const plain: any = { n: 1 }
const nullReplacer: string | undefined = JSON.stringify(gone, null)
const indented: string | undefined = JSON.stringify(gone, null, 2)
const undefinedReplacer: string | undefined = JSON.stringify(gone, undefined, '-')
console.log('null replacer', nullReplacer)
console.log('indented', indented)
console.log('undefined replacer', undefinedReplacer)
console.log('kept', JSON.stringify(plain, null, 1))
//! expect: null replacer undefined
//! expect: indented undefined
//! expect: undefined replacer undefined
//! expect: kept {
//! expect:  "n": 1
