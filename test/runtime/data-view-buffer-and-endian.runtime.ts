//! expect: 258 513 258
//! expect: 16909060 67305985 -1
//! expect: 6 5 true
//! expect: 3
const shared = new SharedArrayBuffer(3)
class BinaryReader {
  view: DataView
  littleEndian?: boolean
  constructor(bytes: Uint8Array, offset: number, size: number, little?: boolean) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset + offset, size)
    if (little !== undefined) this.littleEndian = little
  }
  short(): number {
    return this.view.getUint16(0, this.littleEndian)
  }
  word(): number {
    return this.view.getUint32(0, this.littleEndian)
  }
  signed(): number {
    return this.view.getInt32(4, this.littleEndian)
  }
  write(value: number): void {
    this.view.setUint16(0, value, this.littleEndian)
  }
}
const data = new Uint8Array([0, 0, 1, 2, 3, 4, 255, 255, 255, 255])
const tail = data.subarray(1)
const big = new BinaryReader(tail, 1, 8, false)
const little = new BinaryReader(tail, 1, 8, true)
const missing = new BinaryReader(tail, 1, 8)
console.log(big.short(), little.short(), missing.short())
console.log(big.word(), little.word(), little.signed())
little.write(0x0506)
console.log(data[2], data[3], little.view.buffer === data.buffer)
console.log(shared.byteLength)
export {}
