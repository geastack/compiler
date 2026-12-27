//! expect: 2 0 0 3 2
//! emitted-once: = gea::runtime::string::utf16Metadata(
//! emitted-has: .cursor = {};\nblock1:

// `continue` in a `while` jumps straight back to the test, so the loop header
// has two back edges. The string's layout scan still belongs before the loop:
// left at the header it rescanned the whole string on every turn (compiler#16).
function countNewlines(text: string): number {
  let count = 0
  let at = 0
  while (at < text.length) {
    if (text.charCodeAt(at) !== 10) {
      at += 1
      continue
    }
    count += 1
    at += 1
  }
  return count
}

console.log(
  countNewlines('a\nb\nc'),
  countNewlines(''),
  countNewlines('abc'),
  countNewlines('é\n😀\n\n'),
  countNewlines('\uD800\n\uDC00\n')
)
