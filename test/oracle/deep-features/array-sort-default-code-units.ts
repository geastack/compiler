//! oracle: node
function units(text: string): string {
  const out: string[] = []
  for (let i = 0; i < text.length; i++) out.push(text.charCodeAt(i).toString(16))
  return out.join('.')
}
export function main(): string {
  const words = ['\uFFFF', 'z', '\u{1F600}', '\uFF21', 'a\u{20BB7}', 'a\uE000', '\u{10FFFF}', '\uD7FF', '\uDBFF', '\u00E9']
  const sorted = words.slice().sort()
  const mixed: any[] = JSON.parse('["\uFFFD", 3, "\u{1F4A9}", "b", 20]')
  mixed.sort()
  return sorted.map(units).join(' ') + ' | ' + mixed.map((value) => units(String(value))).join(' ')
}
console.log(main())
