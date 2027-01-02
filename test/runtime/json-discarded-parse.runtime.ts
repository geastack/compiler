//! expect: true false false false
//! expect: 3
function validate(text: string) {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}
console.log(validate('{"word":[1,true,null]}'), validate('false null'), validate('[1,]'), validate('{'))
let seen = 0
JSON.parse('{"one":1,"two":2}', (key: string, value: unknown) => {
  seen++
  return value
})
console.log(seen)
