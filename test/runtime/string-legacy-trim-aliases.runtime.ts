//! expect: left [inside  ]
//! expect: right [  inside]
//! expect: aliases true true

function inspectTrim(input: string) {
  console.log('left', '[' + input.trimLeft() + ']')
  console.log('right', '[' + input.trimRight() + ']')
  console.log('aliases', input.trimLeft() === input.trimStart(), input.trimRight() === input.trimEnd())
}
inspectTrim('  inside  ')
