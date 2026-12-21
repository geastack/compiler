export {}
const include = /^#include <(\w+)>/gm
let visits = 0
function expand(source: string): string {
  return source.replace(include, (match: string, name: string) => {
    // Bound a broken reentrant traversal without masking extra callbacks.
    if (++visits > 4) return 'unexpected'
    return expand(name === 'a' ? '#include <b>' : name)
  })
}
//! expect: b c 3
console.log(expand('#include <a>\n#include <c>').split('\n').join(' '), visits)
const letters = /x/g
//! expect: 05 5
console.log(
  'xx'.replace(letters, () => {
    const prior = letters.lastIndex
    letters.lastIndex = 5
    return String(prior)
  }),
  letters.lastIndex
)
