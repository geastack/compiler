//! expect: astral=61 d83d.de00 ffff
//! expect: halves=7a d800 d800.78 d800.dc00 d800.ffff d835.dc9c dc00 e000 ff21
//! expect: prefixed=2:61.62 10:69.6a 15:6e.6f 16:6f.70 18:d83d.de00 17:70.dc00 17:70.ff21 17:d83d.de00 16:6f.dc00 16:6f.ff21 12:d83d.de00 11:6a.dc00 11:6a.ff21 4:d83d.de00 3:62.dc00 3:62.ff21
//! expect: dynamic=31 61 61.62.63.64.65.66.67.68.69.6a.6b.6c.6d.6e.6f.d83d.de00 61.62.63.64.65.66.67.68.69.6a.6b.6c.6d.6e.6f.ffff d83d.de00 ffff
//! expect: numbers=1,10,100,9
// `sort()` with no comparator orders the elements' strings by UTF-16 code
// unit. The runtime holds a string as UTF-8, whose byte order is code point
// order, and that disagrees with code unit order where a character from
// U+E000..U+FFFF or a surrogate half meets one past U+FFFF: U+FFFF sorts
// after U+1F600, whose first code unit is 0xD83D. Each string is printed as
// its code units in hex, so a lone surrogate prints the same in every engine.
// The `prefixed` strings put that split at byte 10, 15 and 16, inside, at the
// end of and just past the comparison's second eight-byte word.

const units = (text: string): string => {
  let out = ''
  for (let index = 0; index < text.length; index++) out += (index === 0 ? '' : '.') + text.charCodeAt(index).toString(16)
  return out
}

const astral: string[] = ['\uFFFF', '\u{1F600}', 'a']
astral.sort()
console.log('astral=' + astral.map(units).join(' '))

const halves: string[] = ['\uDC00', '\u{10000}', '\uD800', '\uD800x', '\uD800\uFFFF', '\uE000', '\uFF21', '\u{1D49C}', 'z']
halves.sort()
console.log('halves=' + halves.map(units).join(' '))

const prefixed: string[] = []
for (const prefix of ['ab', 'abcdefghij', 'abcdefghijklmno', 'abcdefghijklmnop'])
  prefixed.push(prefix + '\uFF21', prefix + '\u{1F600}', prefix + '\uDC00', prefix)
prefixed.sort()
console.log('prefixed=' + prefixed.map((text) => String(text.length) + ':' + units(text.slice(text.length - 2))).join(' '))

const dynamic: any[] = JSON.parse('["\uFFFF", "\u{1F600}", 1, "a", "abcdefghijklmno\uFFFF", "abcdefghijklmno\u{1F600}"]')
dynamic.sort()
console.log('dynamic=' + dynamic.map((value) => units(String(value))).join(' '))

const numbers: number[] = [10, 9, 1, 100]
numbers.sort()
console.log('numbers=' + numbers.join(','))
