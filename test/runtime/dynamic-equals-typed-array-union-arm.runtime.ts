//! expect: same=true|other=false|number=true|string=false|ne=true
//! expect: int same=true|int copy=false
//! emitted-lacks: conversion:typed-array

// A box compared with a union whose arms include typed arrays. three's
// `WebGLCapabilities` asks `utils.convert(type) !== gl.getParameter(...)`, an
// `any` against `string | number | Float32Array | Int32Array`. A typed array is
// a reference: the box holds the same object or it does not, so the arm is
// answered by identity, never by boxing the array to meet the other side.

const opaque = (value: any): any => value

const floats = new Float32Array([1, 2])
const ints = new Int32Array([3])

const parameter = (name: number): string | number | Float32Array | Int32Array =>
  name === 0 ? floats : name === 1 ? ints : name === 2 ? 7 : 'seven'

const boxedFloats = opaque(floats)
const boxedCopy = opaque(new Float32Array([1, 2]))
const boxedSeven = opaque(7)

console.log(
  'same=' +
    String(boxedFloats === parameter(0)) +
    '|other=' +
    String(boxedCopy === parameter(0)) +
    '|number=' +
    String(boxedSeven === parameter(2)) +
    '|string=' +
    String(boxedSeven === parameter(3)) +
    '|ne=' +
    String(boxedFloats !== parameter(1))
)
console.log('int same=' + String(opaque(ints) === parameter(1)) + '|int copy=' + String(opaque(new Int32Array([3])) === parameter(1)))
