export {}
interface Row {
  id: number
  name: string
}
const attempt = (label: string, read: () => unknown): void => {
  try {
    console.log(label + '=' + String(read()))
  } catch (error) {
    console.log(label + ' ' + (error instanceof TypeError ? 'TypeError' : 'other'))
  }
}
const row = (): any => JSON.parse('{"id":1,"name":null,"flag":true}')
const scale = (price: number): number => price * 2
const callAny = (callee: any, value: any): any => callee(value)
const callBare = (callee: any): any => callee()
attempt('number', () => row().name as number)
attempt('bigint', () => row().id as bigint)
attempt('string', () => row().id as string)
attempt('boolean', () => row().id as boolean)
attempt('field', () => (row() as Row).name.length)
attempt('missing', () => (row() as { absent: string }).absent)
attempt('missing-typeof', () => typeof (row() as { absent: string }).absent)
attempt('argument', () => callAny(scale, null))
attempt('omitted', () => callBare(scale))
attempt('valid', () => (row() as Row).id)
console.log('alive')
//! expect: number TypeError
//! expect: bigint TypeError
//! expect: string TypeError
//! expect: boolean TypeError
//! expect: field TypeError
//! expect: missing TypeError
//! expect: missing-typeof TypeError
//! expect: argument TypeError
//! expect: omitted TypeError
//! expect: valid=1
//! expect: alive
