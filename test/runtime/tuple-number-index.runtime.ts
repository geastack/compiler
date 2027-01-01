const words = ['red', 'green', 'blue'] as const
const palette = { values: [17, 29, 61] } as const
function sample(index: number) {
  console.log(words[index % words.length]!, palette.values[Math.floor(index % palette.values.length)]!)
}
sample(4)
sample(2)
//! expect: green 29
//! expect: blue 61
