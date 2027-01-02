//! expect: 2 3
const takes = { walk: { n: 2 }, run: { n: 3 } }
const streams = Object.fromEntries(Object.entries(takes).map(([name, { n }]) => [name, new Int16Array(n)])) as Record<
  keyof typeof takes,
  Int16Array
>
function get(take: keyof typeof takes) {
  return streams[take].length
}
console.log(get('walk'), get('run'))
