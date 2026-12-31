//! expect: typed=false,true,false,true,true
//! expect: prefixed=false,true,false,true
//! expect: literal=false,false
//! expect: long-literal=true,true,false,false
//! expect: boundary=01101 00101 00101 00011 00101
//! expect: concatenated=false,true
//! expect: joined=false,false,true,false,true,true,true
//! expect: dynamic=false,true,false,true
//! expect: locale=1,-1
//! expect: search=true,3,4
//! expect: comparator=12,11,2,1
//! emitted-has: < ("2026-12-31T23:59:59.999Z"))
//! emitted-has: gea::runtime::string::isGreaterThanOrEqual(("abcdefghij
// `<`, `>`, `<=` and `>=` over two strings, a dynamic comparison of two
// strings, `localeCompare` and a default `sort()` all answer ECMA-262's
// IsLessThan, which orders by UTF-16 code unit: U+FFFF is greater than
// U+1F600, whose first code unit is 0xD83D, though its UTF-8 bytes are less.
// A program that sorts and then binary-searches with `<` finds every element
// only if the two agree. A constant with no code unit from 0xD000 up keeps
// `std::string`'s byte comparison, which agrees with code unit order against
// it; `boundary` compares across that line.

const words: string[] = ['\uFFFF', '\u{1F600}', 'abcdefghij\uFFFF', 'abcdefghij\u{1F600}']
const x = words[0] ?? ''
const y = words[1] ?? ''
console.log('typed=' + [x < y, x > y, x <= y, x >= y, y < x].join(','))
const longX = words[2] ?? ''
const longY = words[3] ?? ''
console.log('prefixed=' + [longX < longY, longX > longY, longX <= longY, longX >= longY].join(','))
console.log('literal=' + [x < '\u{1F600}', '\u{1F600}' > x].join(','))
const stamps: string[] = ['2026-06-01T12:00:00']
const stamp = stamps[0] ?? ''
console.log(
  'long-literal=' +
    [
      stamp >= '2026-01-01T00:00:00',
      stamp < '2026-12-31T23:59:59.999Z',
      longX < 'abcdefghij\u{1F600} and enough text to leave the inline buffer',
      'abcdefghij\u{1F600} and enough text to leave the inline buffer' >= longX
    ].join(',')
)
const boundaries: string[] = ['\uCFFF', '\uD000', '\uDC00', '\uFFFF', '\u{1F600}']
console.log(
  'boundary=' +
    boundaries
      .map((text) => [text < '\uCFFF', text < '\uD000', text < '\uFF21', '\uE000' <= text, text > 'z\uCFFF'].map(Number).join(''))
      .join(' ')
)
console.log('concatenated=' + [x + longX < y, y + 'a' < x].join(','))
// A high and a low surrogate joined at run time are stored as two three-byte
// halves, not as the four bytes of the character they spell, and must still
// compare equal to it.
const halves: string[] = ['\uD83D', '\uDE00']
const high = halves[0] ?? ''
const joined = high + (halves[1] ?? '')
console.log('joined=' + [joined < y, joined > y, joined <= y, y < joined, high < y, x > joined, high + 'a' < y].join(','))

const p: any = '\uFFFF'
const q: any = '\u{1F600}'
console.log('dynamic=' + [p < q, p > q, p <= q, p >= q].join(','))

console.log('locale=' + x.localeCompare(y) + ',' + y.localeCompare(x))

const sorted: string[] = ['\u{1F600}', 'a', '\uFFFF', '', '\u{10000}']
sorted.sort()
let ordered = true
for (let index = 0; index + 1 < sorted.length; index++) if (!((sorted[index] ?? '') <= (sorted[index + 1] ?? ''))) ordered = false
const find = (target: string): number => {
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((sorted[middle] ?? '') < target) low = middle + 1
    else high = middle
  }
  return low < sorted.length && sorted[low] === target ? low : -1
}
console.log('search=' + ordered + ',' + find('\u{1F600}') + ',' + find('\uFFFF'))

const compared = words.slice().sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
console.log('comparator=' + compared.map((text) => text.length).join(','))
