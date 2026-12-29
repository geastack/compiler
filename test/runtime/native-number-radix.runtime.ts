// Compare the radix spellings with JavaScript, including a recurring half
// and a binary fraction that needs all 52 significant fraction bits.
console.log((1.5).toString(9), (1.5).toString(17))
console.log((1.2).toString(2))
console.log((1.2).toString(9), (1.2).toString(17), (1.2).toString(36), (1.2).toString(36.9))
// Carry through trailing fours in base five, round an odd digit on a tie,
// and leave unrepresented low-order digits of a large integer at zero.
console.log((-1.4).toString(5), (1.5).toString(3), (1e20).toString(36))
const tiny = Number.MIN_VALUE.toString(2)
console.log(tiny.length, tiny.endsWith('001'), (-0).toString(7), (0.01).toString(11))
let invalidRadixes = 0
for (const radix of [0, 1.99, -2, 37, NaN, Infinity, -Infinity, 1e100]) {
  try {
    // Validate the radix even if the value itself is nonfinite.
    console.log(Infinity.toString(radix))
  } catch (error) {
    if (error instanceof RangeError && error.message === 'toString() radix argument must be between 2 and 36') invalidRadixes++
  }
}
console.log(invalidRadixes)
//! expect: 1.44444444444444444 1.8888888888888
//! expect: 1.0011001100110011001100110011001100110011001100110011
//! expect: 1.1717171717171717 1.36da36da36da3 1.7777777777 1.7777777777
//! expect: -1.2 1.111111111111111111111111111111112 l3r41ifs0p800
//! expect: 1076 true 0 0.012345678a01234566
//! expect: 8
