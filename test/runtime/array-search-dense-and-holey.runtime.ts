// indexOf, lastIndexOf and includes scan an ordinary array's cells in place,
// with or without holes, and includes walks element by element once a hole or an
// undefined flag could make it refuse. Each case here has to answer the same as
// an engine.

const numbers: number[] = [1, NaN, -0, 0, 2]
//! expect: nan=-1,true,-1
console.log('nan=' + numbers.indexOf(NaN) + ',' + numbers.includes(NaN) + ',' + numbers.lastIndexOf(NaN))
//! expect: zero=2,2,3,3,true
console.log(
  'zero=' +
    numbers.indexOf(0) +
    ',' +
    numbers.indexOf(-0) +
    ',' +
    numbers.lastIndexOf(-0) +
    ',' +
    numbers.lastIndexOf(0) +
    ',' +
    numbers.includes(-0)
)
//! expect: from=4,0,-1,-1,0,4,true,false
console.log(
  'from=' +
    numbers.indexOf(2, -1) +
    ',' +
    numbers.indexOf(1, -100) +
    ',' +
    numbers.indexOf(1, 100) +
    ',' +
    numbers.indexOf(2, Infinity) +
    ',' +
    numbers.indexOf(1, -Infinity) +
    ',' +
    numbers.indexOf(2, 3.7) +
    ',' +
    numbers.includes(-0, -2) +
    ',' +
    numbers.includes(1, -4)
)
//! expect: last-from=0,-1,4,-1,2,3
console.log(
  'last-from=' +
    numbers.lastIndexOf(1, -5) +
    ',' +
    numbers.lastIndexOf(1, -6) +
    ',' +
    numbers.lastIndexOf(2, Infinity) +
    ',' +
    numbers.lastIndexOf(2, -Infinity) +
    ',' +
    numbers.lastIndexOf(0, 2.9) +
    ',' +
    numbers.lastIndexOf(0, 100)
)

const long = 'an element long enough to live on the heap, not in the string'
const astral = '\u{1F600} an astral element long enough to live on the heap'
const words: string[] = ['short', long, astral, long + '!', long]
//! expect: words=1,4,2,true,-1,false,3
console.log(
  'words=' +
    words.indexOf(long) +
    ',' +
    words.lastIndexOf(long) +
    ',' +
    words.indexOf(astral) +
    ',' +
    words.includes('short') +
    ',' +
    words.indexOf(long.slice(0, 20)) +
    ',' +
    words.includes(astral, 3) +
    ',' +
    words.indexOf(long + '!')
)

const holey: (number | undefined)[] = [1, , 3, undefined]
//! expect: holey=3,true,3,2,0
console.log(
  'holey=' +
    holey.indexOf(undefined) +
    ',' +
    holey.includes(holey[2], 2) +
    ',' +
    holey.lastIndexOf(holey[1]) +
    ',' +
    holey.indexOf(3) +
    ',' +
    holey.lastIndexOf(holey[0], -4)
)

const named: (string | undefined)[] = ['a', undefined, long]
const gapped: (string | undefined)[] = ['a', , long]
//! expect: present=true,false,true,false
console.log('present=' + named.includes(long) + ',' + named.includes('b') + ',' + gapped.includes(long) + ',' + gapped.includes('b'))

const grown: string[] = ['a', long]
grown[5] = long
// A hole's cell holds the element type's default, '' or 0, which must not match.
const sparse: number[] = [1]
sparse[3] = 2
//! expect: grown=1,5,5,-1,6,-1,-1,-1,-1
console.log(
  'grown=' +
    grown.indexOf(long) +
    ',' +
    grown.lastIndexOf(long) +
    ',' +
    grown.indexOf(long, 2) +
    ',' +
    grown.indexOf('b') +
    ',' +
    grown.length +
    ',' +
    grown.indexOf('') +
    ',' +
    grown.lastIndexOf('') +
    ',' +
    sparse.indexOf(0) +
    ',' +
    sparse.lastIndexOf(0)
)

const empty: number[] = []
const single: string[] = [long]
//! expect: small=-1,-1,false,0,0,true,-1
console.log(
  'small=' +
    empty.indexOf(1) +
    ',' +
    empty.lastIndexOf(1) +
    ',' +
    empty.includes(1) +
    ',' +
    single.indexOf(long) +
    ',' +
    single.lastIndexOf(long) +
    ',' +
    single.includes(long) +
    ',' +
    single.indexOf(long, 1)
)

const many: number[] = []
for (let i = 0; i < 40; i++) many.push(i * 0.5)
//! expect: many=39,39,true,-1
console.log('many=' + many.indexOf(19.5) + ',' + many.lastIndexOf(19.5) + ',' + many.includes(0) + ',' + many.indexOf(19.25))

const mixed: (string | number)[] = ['1', 1, NaN, '01', -0]
//! expect: mixed=1,0,-1,true,4,3
console.log(
  'mixed=' +
    mixed.indexOf(1) +
    ',' +
    mixed.indexOf('1') +
    ',' +
    mixed.indexOf(NaN) +
    ',' +
    mixed.includes(NaN) +
    ',' +
    mixed.indexOf(0) +
    ',' +
    mixed.indexOf('01')
)

const frozen: string[] = Object.freeze([long, 'b', long]) as string[]
//! expect: frozen=0,2,true
console.log('frozen=' + frozen.indexOf(long) + ',' + frozen.lastIndexOf(long) + ',' + frozen.includes('b'))

const flags: boolean[] = [true, true, false]
//! expect: flags=2,1,true
console.log('flags=' + flags.indexOf(false) + ',' + flags.lastIndexOf(true) + ',' + flags.includes(false))
