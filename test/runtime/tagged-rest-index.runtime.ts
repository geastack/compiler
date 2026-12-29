export {}
const tags = { read: (_: TemplateStringsArray, ...values: string[]) => values[1] }
function getTags() {
  return tags
}
let count = 0
function next() {
  count++
  return 'v' + count
}
const missing = getTags().read`a${next()}b`
const present = getTags().read`a${next()}b${next()}c`
console.log(missing === undefined, present, count)
//! expect: true v3 3
