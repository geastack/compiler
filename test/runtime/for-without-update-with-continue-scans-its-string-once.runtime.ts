//! expect: 3 0 0 3 2
//! emitted-once: = gea::runtime::string::utf16Metadata(
//! emitted-has: .cursor = {};\nblock1:

// A `for` with no update clause sends `continue` straight back to the test, as
// a `while` does, so its header has two back edges and the string's layout scan
// still belongs before the loop.
function countLetters(text: string): number {
  let count = 0
  for (let at = 0; at < text.length;) {
    if (text.charCodeAt(at) === 10) {
      at += 1
      continue
    }
    count += 1
    at += 1
  }
  return count
}

console.log(countLetters('a\nb\nc'), countLetters(''), countLetters('\n\n'), countLetters('é\n😀\n\n'), countLetters('\uD800\n\uDC00\n'))
