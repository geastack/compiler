import { nativeOptimization } from '../scripts/native-optimization.mjs'
import { executableSuffix } from './executable-suffix.mjs'
import { sanitizerArguments, sanitizerEnvironment } from './sanitizer.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { compile } from '../dist/compiler.js'
import { noPluginCapabilities } from '../dist/plugins/model.js'
import { cppBodyName } from '../dist/targets/cpp/types.js'

const root = resolve(import.meta.dirname, '..')
const entry = resolve(root, 'test/native-function-signatures.ts')
const declarationFileName = resolve(root, 'test/native-function-signatures.d.ts')
// An include spelling never carries a backslash (native inspection refuses
// one), so a Windows path is spelled with the forward slashes clang also takes.
const header = resolve(root, 'test/native-signatures.h').replaceAll('\\', '/')
const aliases = `declare const integerBrand: unique symbol;
declare const narrowBrand: unique symbol;
type int = number & { readonly [integerBrand]?: never };
type i32 = number & { readonly [narrowBrand]?: never };
type int32 = number & { readonly [narrowBrand]?: never };
declare const fixedBrand: unique symbol;
type fixed<W extends 32,F extends number> = number & {readonly [fixedBrand]?: readonly ['gea.fixed.v1',W,F]};
declare function integerHost(callback: (value: int) => void): number;`
const plugin = {
  name: 'integer-contract-fixture',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      nativeFunctionDeclarations: [
        {
          declarationFileName,
          declarationName: 'integerHost',
          inspection: { cppFunction: 'gea::signature_test::integerAlias', headers: [header] }
        }
      ],
      hostFunctions: new Map([['integerHost', 'gea::signature_test::integerAlias']]),
      hostPreambles: new Map([['gea::signature_test::integerAlias', [`#include "${header}"`]]])
    }
  })
}
const scenarios = [
  {
    // `(a / b) | 0` is how JavaScript spells an integer division, and the
    // double quotient of two 32-bit integers truncates to the same answer.
    name: 'quotient-under-an-operator',
    source: `function test(a: i32, b: i32) {
  const packed = new Int32Array(2)
  packed[0] = a
  const plain: i32 = (a / b) | 0
  const shifted: i32 = (((a >> 1) << 3) / b) >> 1
  const read: i32 = ~(packed[0] / b)
  console.log(plain, shifted, read, (a / b) >>> 1)
}
test(7, 2)
test(-7, 2)
test(5, 0)
test(-2147483648, -1)`,
    expected: '3 6 -4 1\n-3 -8 2 2147483646\n0 0 -1 0\n-2147483648 0 2147483647 1073741824\n',
    signature: /integerQuotient<std::int32_t, std::int32_t>/,
    forbidden: /static_cast<double>\([^;]* \/ /,
    noBoxing: true
  },
  {
    // Anywhere else a quotient keeps its fraction, and an operand that may
    // leave 32 bits keeps the double division under an operator too.
    name: 'quotient-keeps-its-fraction',
    source: `function test(a: i32, b: int) {
  const half = a / 2
  const wide: i32 = (b / a) | 0
  console.log(half, half | 0, wide)
}
test(7, 9007199254740991)
test(3, 30)`,
    expected: '3.5 3 613566756\n1.5 1 10\n',
    signature: / \/ /,
    noBoxing: true
  },
  {
    // A literal index is as good as a counter: the element stays an integer
    // on the way in and on the way out.
    name: 'literal-index-keeps-integers',
    source: `function step(list: Int32Array, small: Uint8Array, wide: Float64Array, by: i32) {
  list[0] = by * 3
  list[1] = list[0] - 2
  small[1] = by + 256
  wide[0] = by
  wide[1] = by / 2
  return list[1] + small[1]
}
const list = new Int32Array(2)
const small = new Uint8Array(1)
const wide = new Float64Array(2)
console.log(step(list, new Uint8Array(2), wide, 7), list.toString(), wide.toString())
list[5] = 3
small[1] = 4
console.log(list.length, small.length)`,
    expected: '26 21,19 7,3.5\n2 1\n',
    signature: /setElementIntegerAtIndex\(0, [\s\S]*elementIntegerAtIndex\(0\)/,
    noBoxing: true
  },
  {
    // A module's constant bounds an index as well as the literal would: no
    // compare per access. A table shorter than the mask keeps the ordinary reads.
    name: 'named-mask-needs-no-check',
    source: `const reach: i32 = 7
function scatter(table: Int32Array, from: i32, count: i32) {
  for (let i: i32 = 0; i < count; i++) {
    const at: i32 = from + i * 3
    table[at & reach] += i
    table[(at + 1) & reach] += 10
  }
  return table.toString()
}
console.log(scatter(new Int32Array(8), -6, 5))
console.log(scatter(new Int32Array(7), 9, 2))`,
    expected: '2,10,0,13,10,1,14,10\n0,0,10,0,1,10,0\n',
    signature: /writeIntegerInBounds\(gea_dense_/,
    forbidden: /gea_dense_extent_/,
    noBoxing: true
  },
  {
    // A copy that runs to a module's constant is checked once before the loop.
    // An array shorter than the constant keeps JavaScript's answer.
    name: 'constant-bound-copy-is-checked-once',
    source: `const width: i32 = 6
function copy(from: Int16Array, to: Int16Array, row: i32) {
  for (let i: i32 = 0; i < width; i++) {
    to[row + i] = from[row + i]
  }
  return to.toString()
}
const cells = new Int16Array([1, 2, 3, 4, 5, 6, 7, 8])
console.log(copy(cells, new Int16Array(8), 2))
console.log(copy(cells, new Int16Array(4), 0))
console.log(copy(cells, new Int16Array(10), 1))`,
    expected: '0,0,3,4,5,6,7,8\n1,2,3,4\n0,2,3,4,5,6,7,0,0,0\n',
    signature: /writeIntegerInBounds\(gea_dense_/,
    noBoxing: true
  },
  {
    // An index several accesses share is written once and used by name. The
    // check before the loop covers it; one that fails keeps JavaScript's answer.
    name: 'shared-index-needs-no-check',
    source: `function sum(cells: Int32Array, out: Int32Array, row: i32, stride: i32) {
  for (let i: i32 = 1; i < stride - 1; i++) {
    const at: i32 = row + i
    const here: i32 = cells[at]
    if (here > 2) {
      out[at] = here + cells[at - 1] + cells[at + 1]
    }
  }
  return out.toString()
}
const cells = new Int32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
console.log(sum(cells, new Int32Array(12), 4, 4))
console.log(sum(cells, new Int32Array(10), 8, 4))
function late(cells: Int32Array, count: i32) {
  let total: i32 = 0
  let i: i32 = 0
  while (i < count) {
    i++
    const at: i32 = i
    if (at < 12) total += cells[at]
  }
  return total
}
console.log(late(cells, 11), late(cells, 12))`,
    expected: '0,0,0,0,0,18,21,0,0,0,0,0\n0,0,0,0,0,0,0,0,0,30\n77 77\n',
    signature: /writeIntegerInBounds\(gea_dense_/,
    forbidden: /gea_dense_extent_/,
    noBoxing: true
  },
  {
    // One mask bounds a cell and its neighbours at fixed distances. A table too
    // short for the furthest of them keeps the ordinary reads and writes.
    name: 'masked-neighbours-need-no-check',
    source: `const inside: i32 = 7
function spread(table: Int32Array, places: Int32Array, count: i32) {
  for (let n: i32 = 0; n < count; n++) {
    const place: i32 = places[n]
    const at: i32 = place & inside
    const beside: i32 = at + 1
    table[at] += place
    table[beside] += 10
    if (place > 3) {
      table[at + 4] += table[beside + 1]
    }
  }
  return table.toString()
}
const places = new Int32Array([2, 5, -1, 9])
console.log(spread(new Int32Array(12), places, 4))
console.log(spread(new Int32Array(11), places, 4))
function both(table: Int32Array, count: i32) {
  for (let n: i32 = 0; n < count; n++) {
    table[n] += table[(n & inside) + 1]
  }
  return table.toString()
}
console.log(both(new Int32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 10))`,
    expected: '0,9,12,10,0,15,10,-1,10,0,0,0\n0,9,12,10,0,15,10,-1,10,0,0\n3,5,7,9,11,13,15,17,14,17\n',
    signature: /size\(\) >= 12/,
    noBoxing: true
  },
  {
    // The usual way to truncate, for a value declared `f32`: no double.
    name: 'float-truncates-in-single-precision',
    source: `type f32 = number & {readonly __f32?:never}
function test(x: f32, scale: f32) {
  const whole: i32 = (x * scale) | 0
  const kept: f32 = x
  console.log(whole, kept | 0, (kept | 0) + 0.5)
}
test(7.75, 2)
test(-7.75, 2)
test(3000000000, 1)
test(-5000000000, 3)
test(NaN, 1)
test(Infinity, 1)`,
    expected: '15 7 7.5\n-15 -7 -6.5\n-1294967296 -1294967296 -1294967295.5\n-2115098624 -705032704 -705032703.5\n0 0 0.5\n0 0 0.5\n',
    signature: /toDeclaredInteger<std::int32_t>\(/,
    forbidden: /gea::bitwiseOr\(/,
    noBoxing: true
  },
  {
    name: 'indexed-numeric-array',
    source: `function update(xs: number[], i: i32) {
  xs[i] = 7
  console.log(xs[i], xs.length)
}
const xs = [1,2]
update(xs,1)
update(xs,4)
update(xs,2)`,
    expected: '7 2\n7 5\n7 5\n',
    signature: /setElementAtIndex/,
    noBoxing: true
  },
  {
    name: 'indexed-columns-checked',
    source: `function test(n:i32){
 const x=new Int32Array(4)
 const y=new Uint16Array(3)
 let i:i32=n;while(i>0){i--;
   const j:i32=(i*3)%4
   x[j] += 3
   y[j] = x[j] + 1; y[j - 5] = 90; if(j===0)continue;
 }
 console.log(x[3],y[2])
}
test(0);test(8)`,
    expected: '0 0\n6 7\n',
    signature: /::readColumn\(/,
    noBoxing: true
  },
  {
    // One length test on entry covers every access under a constant mask, for
    // reads and writes, with the mask named or written in place.
    name: 'masked-columns-proven-once',
    source: `const mask: i32 = 7
function test(n:i32,size:i32){
 const x=new Int32Array(size)
 const y=new Uint16Array(4)
 let i:i32=n;while(i>0){i--;
   const at:i32=i*3
   x[(at + 1) & mask] += 5
   if(at===6)continue
   y[i & 3] = x[(at + 1) & mask] + 1
 }
 let sum=0
 for(let i:i32=0;i<size;i++)sum+=x[i]
 console.log(sum,y[0],y[3])
}
test(0,8);test(8,8);test(9,8)`,
    expected: '0 0 0\n40 6 6\n45 11 6\n',
    signature:
      /gea_masked_ok_\d+ = gea_masked_data_\d+ != nullptr && [\s\S]*gea_masked_ok_\d+[^;]*\)\) gea::TypedArray<int32_t>::writeIntegerInBounds\(gea_masked_data_/,
    forbidden: /::readColumn\(/,
    noBoxing: true
  },
  {
    // A table shorter than its mask is never on the proven path: writes past
    // the end are dropped, and only the in-range half lands.
    name: 'masked-column-short-table',
    source: `function test(size:i32){
 const x=new Int32Array(size)
 const y=new Uint16Array(4)
 let i:i32=16;while(i>0){i--;
   x[i & 7] = i
   if(i===2)continue
   y[i & 3] = i
 }
 let sum=0
 for(let i:i32=0;i<size;i++)sum+=x[i]
 console.log(size,sum,y[0],y[3])
}
test(8);test(5);test(0)`,
    expected: '8 28 0 3\n5 10 0 3\n0 0 0 3\n',
    signature: /size\(\) > 7u[\s\S]*writeColumnSlow/,
    noBoxing: true
  },
  {
    // Float columns take the same proof. Two views of one buffer see each
    // other's stores, and a short buffer still drops the writes past its end.
    name: 'masked-float-columns-share-a-buffer',
    source: `type f32 = number & {readonly __f32?:never}
function test(size:i32){
 const words=new Int32Array(size)
 const floats=new Float32Array(words.buffer)
 let i:i32=8;while(i>0){i--;
   const at:i32=i << 1
   words[at & 15] = i * 3
   floats[(at + 1) & 15] = i
   if(i===5||at+1>=size)continue
   const q:f32 = words[at & 15]
   floats[(at + 1) & 15] = q * 0.25
   const back:f32 = floats[(at + 1) & 15]
   if(i<4)floats[at & 15] = back + 1
 }
 let sum=0
 for(let i:i32=0;i<size;i++)sum+=words[i] % 1000
 console.log(size,sum,size>3?floats[2]:-1,size>7?floats[7]:-1,size>9?words[8]:-1)
}
test(16);test(9);test(0)`,
    expected: '16 6058 1.75 2.25 12\n9 4412 1.75 2.25 -1\n0 0 -1 -1 -1\n',
    signature:
      /GEA_LIKELY\(gea_masked_ok_\d+\) \? gea::TypedArray<float>::readInBounds\(gea_masked_data_[\s\S]*gea_masked_ok_\d+\)\) gea::TypedArray<float>::writeFloatInBounds\(gea_masked_data_/,
    noBoxing: true
  },
  {
    // Storing a number into a typed view cannot end a borrow of the object
    // whose fields are read before and after it.
    name: 'borrow-across-typed-store',
    source: `class Point {x:i32=1; y:i32=2}
function run(n:i32) {
  const out = new Int32Array(4)
  const ps = [new Point(),new Point()]
  for (let i:i32=0;i<n;i++) {
    const j:i32=(i*3)&1
    const p = ps[j]
    out[i & 3] = p.x
    p.x = p.y + i
    out[(i + 1) & 3] = p.x
  }
  console.log(out[0],out[1],out[2],out[3])
}
run(0);run(6)`,
    expected: '0 0 0 0\n4 5 7 3\n',
    signature: /borrowElementWithLimit/,
    noBoxing: true
  },
  {
    name: 'unsigned-other-divisor',
    source: `function product(out: Uint16Array, a: Uint16Array, b: Uint16Array, n: i32) {
  for (let i: i32 = 0; i < n; i++) out[i] = (a[i]! * b[i]!) / 65535
}
const a = new Uint16Array(9)
a.fill(65535)
product(a,a,a,9)
console.log(a[8])`,
    expected: '65535\n',
    signature: /setElement/,
    forbidden: /denseMultiplyHighGuarded\(/,
    noBoxing: true
  },
  {
    name: 'unsigned-normalized-product',
    source: `function product(out: Uint16Array, a: Uint16Array, b: Uint16Array, n: i32) {
  for (let i: i32 = 0; i < n; i++) out[i] = (a[i]! * b[i]!) / 65536
}
const a = new Uint16Array(20)
const b = new Uint16Array(20)
a.fill(65535); b.fill(32768)
product(a, a, a, 19)
console.log(a[0], a[18], a[19])
product(b, a, b, 20)
console.log(b[0], b[19])
a[0] = 32768
product(a.subarray(1), b, a, 19)
console.log(a[1], a[2], a[19])`,
    expected: '65534 65534 65535\n32767 32767\n16383 8191 0\n',
    signature: /denseMultiplyHighGuarded\(/,
    noBoxing: true
  },
  {
    name: 'fixed-mixed-scales',
    source: `function run(dx:i32, inv:i32){
  const x: fixed<32,10> = dx / 1024
  const y: fixed<32,19> = inv / 524288
  const unit: fixed<32,14> = x*y
  const inc: fixed<32,14> = 0.25
  const sum: fixed<32,14> = unit+inc
  console.log(sum)
}
run(1024,262144);run(-1024,262144)`,
    expected: '0.75\n-0.25\n',
    signature: /roundedWideProduct<15>/,
    noBoxing: true
  },
  {
    name: 'fixed-signed-product',
    source: `function scale(value:i32, gain:i32):i32{
  const a:fixed<32,14> = value / 16384
  const b:fixed<32,14> = gain / 16384
  const product:fixed<32,14> = a*b
  return Math.round(product * 16384) | 0
}
console.log(scale(-1,8192),scale(1,8192),scale(2147483647,2147483647),scale(-3,8192))`,
    expected: '0 1 -262144 -1\n',
    signature: /roundedWideProduct<14>/,
    forbidden: /round_invoke|float64Product/,
    noBoxing: true
  },
  {
    name: 'shared-owner-dense-limit',
    source: `class Point {x:i32=1; y:i32=2}
function run(n:i32){
 const ps=[new Point(),new Point()]
 let sum:i32=0
 for(let i:i32=0;i<n;i++){
   const first=ps[i]
   let x:i32=first.x
   for(let j:i32=0;j<n;j++){
     const k:i32=(j+i)%2; const other=ps[k]
     x+=other.x+other.y
     other.y++
   }
   first.x=x
   sum+=x
 }
 console.log(sum)
}
run(0);run(2)`,
    expected: '0\n22\n',
    signature: /::Borrowed [\s\S]*plainDenseThrough\(0\)[\s\S]*readElementAtIndex[\s\S]*borrowElementWithLimit[^;]*\.borrow\(\)/,
    noBoxing: true
  },
  {
    name: 'stable-indexed-typed-store',
    source: `class Point {x:i32=1; y:i32=2}
function run(size:i32,n:i32) {
  const values = new Uint16Array(size)
  const ps = [new Point(),new Point()]
  for (let i:i32=0;i<n;i++) {
    const j:i32=(i*3)&1
    const p = ps[j]
    const x:i32 = p.x + p.y
    p.x = x
    values[i-1] = x + 65536
  }
  console.log(values[0],values[1],ps[0].x)
}
run(2,5); run(2,0)`,
    expected: '3 5 7\n0 0 1\n',
    signature:
      /gea_borrow_limit_0_base = [^;]*cells\.data\(\)[\s\S]*borrowElementWithLimit[^;]*gea_borrow_limit_0_base[\s\S]*writeIntegerInBounds\(gea_store_data_/,
    noBoxing: true
  },
  {
    name: 'masked-float32-borrow',
    source: `class Point {x:i32=0; y:i32=1}
function run(size:i32,n:i32) {
  const values = new Float32Array(size)
  values[0] = 0.25
  values[1] = -1.5
  const ps = [new Point(),new Point()]
  let sum = 0
  for (let i:i32=0;i<n;i++) {
    const j:i32=(i*3)&1
    const p = ps[j]
    const x = Math.fround(values[(p.x + i) & 1])
    sum += x + p.y
    p.x = 0
  }
  console.log(sum)
}
run(2,4); run(1,1); run(0,0)`,
    expected: '1.5\n1.25\n0\n',
    signature: /TypedArray<float>::readInBounds\(gea_masked_data_.*readMaskedFallback/,
    noBoxing: true
  },
  {
    name: 'nested-arithmetic-borrow',
    source: `function mulQ14(x:i32, y:i32):i32 {return ((x >> 14) * y + (((x & 16383) * y + 8192) >> 14)) | 0}
function shrink(x:i32):i32 { return (mulQ14(x,8192)+1)>>1 }
class Point {x:i32=13;y:i32=2}
function run(n:i32){const ps=[new Point(),new Point()];let sum:i32=0;for(let i:i32=0;i<n;i++){const j:i32=(i*3)&1;const p=ps[j];const m:i32=shrink(p.x);sum+=p.y+m;p.x=13}console.log(sum)}
run(4)`,
    expected: '24\n',
    signature: /gnu::always_inline[\s\S]*gnu::always_inline[\s\S]*borrowElementWithLimit[\s\S]*splitRoundedProduct<14>/,
    noBoxing: true
  },
  {
    name: 'shadowed-number-keeps-owner',
    source: `class Point { x = 1; y = 2 }
function run(n:i32){
 const ps=[new Point(),new Point()]
 const Number = {isFinite(x:number) {ps[0]=new Point();ps[0].y=40;return x>0}}
 let sum = 0
 for(let i:i32=0;i<n;i++){
 const j:i32=i&1; const p=ps[j]
 if(Number.isFinite(p.x))sum+=p.y
 }
 console.log(sum)
}
run(4)`,
    expected: '46\n',
    signature: /readElementAtIndex/,
    forbidden: /NumberConstructor::isFinite|borrowElementWithLimit/,
    noBoxing: true
  },
  {
    name: 'inline-arithmetic-borrow',
    source: `function mulQ14(x:i32, y:i32):i32 {return ((x >> 14) * y + (((x & 16383) * y + 8192) >> 14)) | 0}
class Point {x:i32=13;y:i32=2}
function run(n:i32){const ps=[new Point(),new Point()];let sum:i32=0;for(let i:i32=0;i<n;i++){const j:i32=(i*3)&1;const p=ps[j];const m:i32=mulQ14(p.x,8192);sum+=p.y+m;p.x=13}console.log(sum)}
run(4)`,
    expected: '36\n',
    signature: /gnu::always_inline[\s\S]*borrowElementWithLimit[\s\S]*splitRoundedProduct<14>/,
    noBoxing: true
  },
  {
    name: 'effectful-helper-keeps-owner',
    source: `class Point {x:i32=1; y:i32=2}
const ps=[new Point(),new Point()]
function replace(i:i32):i32 {ps[i]=new Point();ps[i].y=40;return 3}
function run(n:i32){const points=ps;let sum:i32=0;for(let i:i32=0;i<n;i++){const j:i32=(i*3)&1;const p=points[j];const m:i32=replace(j);sum+=p.y+m;p.x=13}console.log(sum)}
run(4)`,
    expected: '96\n',
    signature: /->y/,
    forbidden: /borrowElementWithLimit|gnu::always_inline/,
    noBoxing: true
  },
  {
    name: 'finite-preserves-borrow',
    source: `class Point { x: number = 1.5; y = 2 }
function run(n:i32) {
 const ps = [new Point(), new Point()]
 let sum = 0
 for (let i:i32=0;i<n;i++){
 const p=ps[i % 2]
 if (!Number.isFinite(p.x)) continue
 sum += p.y
 p.x = Infinity
 }
 console.log(sum)
}
run(4)`,
    expected: '4\n',
    signature: /NumberConstructor::isFinite\(\(std::as_const/,
    noBoxing: true
  },
  {
    name: 'split-rounded-product',
    source: `function scale(x: i32, y: i32): i32 {
        return ((x >> 14) * y + (((x & 16383) * y + 8192) >> 14)) | 0
      }
      console.log(scale(3,8192), scale(-3,8192), scale(16383,262144), scale(-2147483648,32768));`,
    expected: '2 -1 -16 0\n',
    signature: /splitRoundedProduct<14>/,
    noBoxing: true
  },
  {
    name: 'borrow-nested-index-limit',
    source: `class Point { x = 1; y = 2 }
      function run(n: i32, size: i32) {
        const points = [new Point(), new Point()];
        const order = new Int32Array(size); order[1] = 1; let sum = 0;
        for (let row: i32 = 0; row < n; row++) {
          for (let i: i32 = 0; i < 6; i++) {
            const j: i32 = order[((i + row) % size) & 1]; const p = points[j];
            sum += p.x + p.y;
            p.x += 1;
          }
        }
        console.log(sum);
      }
      run(0, 2); run(2, 2); run(1, 1);`,
    expected: '0\n66\n33\n',
    signature: /gea_masked_data_/,
    noBoxing: true
  },
  {
    name: 'explicit-i32-field-width',
    source: `class Cell { x: i32 = 0; y = 0 }
      function run() {
        const p = new Cell();
        for (let i: i32 = 0; i < 9; i++) { p.x += i; p.y += i; }
        console.log(p.x, p.y);
        p.x = 2147483647;
        p.x += 1;
        p.y = 4294967296;
        console.log(p.x, p.y);
      }
      run();`,
    expected: '36 36\n-2147483648 4294967296\n',
    signature: /int32_t x;/,
    forbidden: /long long x;/,
    noBoxing: true
  },
  {
    name: 'borrow-stable-index-limit',
    source: `class Point { x = 1; y = 2 }
      function run(n: i32) {
        const points = [new Point(), new Point()];
        let sum = 0;
        for (let i: i32 = 0; i < n; i++) {
          const j: i32 = i % 2; const p = points[j];
          sum += p.x + p.y;
          p.x += 1;
        }
        console.log(sum);
      }
      run(0); run(6);`,
    expected: '0\n24\n',
    signature: /gea_borrow_limit_/,
    noBoxing: true
  },
  {
    name: 'float-product-to-int32',
    source: `type f32 = number & {readonly __f32?:never};
      function scale(x: f32) {
        const k: i32 = x * 0.25;
        return k | 0;
      }
      console.log(scale(765), scale(-765), scale(8589934592), scale(-8589934592));
      console.log(scale(8589935616), scale(-8589935616), scale(NaN), scale(Infinity), scale(-Infinity));
      console.log(scale(2 ** 57 - 2 ** 33), scale(2 ** 57), scale(-(2 ** 57)), scale(2 ** 34));`,
    expected: '191 -191 -2147483648 -2147483648\n-2147483392 2147483392 0 0 0\n-2147483648 0 0 0\n',
    signature: /std::fabs\(gea_value\)/,
    noBoxing: true
  },
  {
    name: 'borrow-indexed-class-fields',
    source: `class Point { x = 1; y = 2 }
      function run() {
        const points = [new Point(), new Point()];
        let sum = 0;
        for (let i: i32 = 0; i < 6; i++) {
          const j: i32 = i % 2; const p = points[j];
          sum += p.x + p.y;
          const old = points[j];
          points[j] = new Point();
          old.x = 8;
          sum += old.x + old.y;
        }
        console.log(sum);
      }
      run();`,
    expected: '78\n',
    signature: /borrowElementAtIndex/,
    forbidden: /gea_borrow_limit_/,
    noBoxing: true
  },
  {
    name: 'rounded-float-square-root',
    source: `function roots(x: number) {
        const f = Math.fround(x);
        const narrow = Math.fround(Math.sqrt(f));
        const full = Math.sqrt(f);
        const wideInput = Math.fround(Math.sqrt(x));
        console.log(narrow === Math.fround(full), narrow === full, wideInput === narrow);
      }
      roots(2);
      roots(1e50);
      roots(-1);
      console.log(1 / Math.fround(Math.sqrt(Math.fround(-0))) < 0);`,
    expected: 'true false true\ntrue true false\nfalse false false\ntrue\n',
    signature: /std::sqrt\(static_cast<float>/,
    noBoxing: true
  },
  {
    name: 'unsigned-high-product',
    source: `function product(out: Uint16Array, a: Uint16Array, b: Uint16Array, n: i32) {
        for (let i: i32 = 0; i < n; i++) out[i] = (a[i]! * b[i]!) >>> 16;
      }
      const a = new Uint16Array(20);
      const b = new Uint16Array(20);
      a.fill(65535); b.fill(32768);
      product(a, a, a, 19);
      console.log(a[0], a[18], a[19]);
      product(b, a, b, 20);
      console.log(b[0], b[19]);
      a[0] = 32768;
      product(a.subarray(1), b, a, 19);
      console.log(a[1], a[2], a[19]);`,
    postlude: `gea::TypedArray<std::uint16_t> left(16), right(15), out(16);
      if (gea::denseMultiplyHighGuarded(out, left, right, 0, 16)) return 1;
      if (gea::denseMultiplyHighGuarded(out, left, right, -1, 8)) return 2;
      if (!gea::denseMultiplyHighGuarded(out, left, right, 1, 15)) return 3;`,
    expected: '65534 65534 65535\n32767 32767\n16383 8191 0\n',
    signature: /denseMultiplyHighGuarded\(/,
    noBoxing: true
  },
  {
    name: 'fixed-point-vector-windows',
    source: `function scale(a: Uint16Array, b: Int32Array, n: i32, gain: i32) {
        const factor: i32 = gain & 8191;
        for (let i: i32 = 0; i < n; i++) a[i] = (a[i]! * factor) >> 12;
        for (let i: i32 = 0; i < n; i++) b[i] = b[i]! >> 1;
      }
      const a = new Uint16Array(19);
      const b = new Int32Array(19);
      a.fill(65535); b.fill(-2147483648);
      a[17] = 3; b[17] = -3;
      scale(a, b, 18, 2048);
      console.log(a[0], b[0], a[17], b[17], a[18], b[18]);
      a[0] = 65535;
      scale(a, b, 1, 8191);
      console.log(a[0]);`,
    expected: '32767 -1073741824 1 -2 65535 -2147483648\n65518\n',
    signature: /denseScaleGuarded\([^\n]*, 12\)[\s\S]*denseScaleGuarded\([^\n]*, 1, 1\)/,
    noBoxing: true
  },
  {
    name: 'fractional-constant-read-across-bodies',
    source: `const tilt = 0.94;
      const scale: i32 = 4096;
      function project(): i32 { return Math.round(tilt * scale); }
      console.log(project());`,
    expected: '3850\n',
    signature: /int32_t/
  },
  {
    name: 'integer-css-union-fields',
    source: `interface Style { left?: number | string; top?: number | string }
      class Position { x: int32 = 0; y: int = 0; }
      function coordinates(x: int32, y: int): Style {
        const position = new Position(); position.x = x; position.y = y;
        return { left: position.x, top: position.y };
      }
      const style = coordinates(-2147483648, 4294967296);
      console.log(style.left, style.top);
      style.left = undefined; style.top = '10px';
      console.log(style.left, style.top);`,
    expected: '-2147483648 4294967296\nundefined 10px\n',
    signature: /int32_t, long long/,
    noBoxing: true
  },
  {
    name: 'integer-css-union-absence',
    source: `function css(value: int32 | string | null | undefined): number | string | null | undefined { return value; }
      function wide(value: int | undefined): number | string | undefined { return value; }
      function main(value: int32, other: int) {
        console.log(css(value), css('12px'), css(null), css(undefined));
        console.log(wide(other), wide(undefined));
      }
      main(37, 4294967296);`,
    expected: '37 12px null undefined\n4294967296 undefined\n',
    signature: /int32_t, long long/,
    noBoxing: true
  },
  {
    name: 'numeric-union-integer-storage',
    source: `function tagged(value: number): int32 | string { return value; }
      console.log(tagged(3.75), tagged(2147483648), tagged(NaN), tagged(Infinity));`,
    expected: '3 -2147483648 0 0\n',
    signature: /int32_t/,
    noBoxing: true
  },
  {
    name: 'wide-integer-number-view-and-overflow',
    source: `function inc(value: int): int { return value + 1; }
      function numeric(value: int): number { return value; }
      function fractional(value: int): number { return value + 0.5; }
      let value: int = 9223372036854774784;
      for (let i = 0; i < 1023; i++) value = inc(value);
      console.log(numeric(value) > 0);
      console.log(inc(value) < 0);
      console.log((value + 0) < Infinity);
      console.log(fractional(3));`,
    expected: 'true\ntrue\ntrue\n3.5\n',
    signature: /CallableObject<long long\(long long\)>/
  },
  {
    name: 'explicit-number-callback-retains-fractions',
    source: 'function frame(value: number) { console.log(value); } integerHost(frame); frame(0.5);',
    expected: '37\n0.5\n',
    signature: /CallableObject<void\(long long\)>/,
    host: 'namespace gea::signature_test { int integerAlias(IntegerCallback callback) { callback(37); return 1; } }'
  },
  {
    name: 'native-bound-through-integer-contract',
    source: `function tick(value: number) {
      let result = value % 1000;
      ${Array.from({ length: 9 }, (_, index) => `result = (result + ${index + 1}) % 1000;`).join('\n')}
      console.log(result);
    } integerHost(value => tick(value));`,
    expected: '82\n',
    signature: /CallableObject<void\(long long\)>/,
    host: 'namespace gea::signature_test { int integerAlias(IntegerCallback callback) { callback(37); return 1; } }',
    noDuplicates: true
  },
  {
    name: 'retained-capture',
    source: 'function register(seed: int) { integerHost(value => console.log(seed + value)); } register(37);',
    expected: '42\n',
    signature: /CallableObject<void\(long long\)>/,
    host: 'namespace gea::signature_test { IntegerCallback retained; int integerAlias(IntegerCallback callback) { retained = callback; return 1; } }',
    postlude: 'gea::signature_test::retained(5);'
  },
  {
    name: 'ambient-inferred-callback',
    source: 'integerHost(value => console.log(value));',
    expected: '0\n37\n2147483647\n-2147483648\n',
    signature: /CallableObject<void\(long long\)>/,
    host: 'namespace gea::signature_test { int integerAlias(IntegerCallback callback) { callback(0); callback(37); callback(2147483647); callback(-2147483647 - 1); return 1; } }'
  },
  {
    name: 'stored-parameter-and-return',
    source: 'function inc(value: int): int { return value + 1; } const stored: (value: int) => int = inc; console.log(stored(37));',
    expected: '38\n',
    signature: /CallableObject<long long\(long long\)>/
  },
  {
    name: 'narrow-parameter-return-and-field',
    source:
      'function hold(value: i32): i32 { return value; } class State { value: i32 = 0; } const state = new State(); state.value = hold(2147483648); console.log(state.value);',
    expected: '-2147483648\n',
    signature: /CallableObject<int32_t\(int32_t\)>/
  },
  {
    name: 'numeric-boundaries',
    source:
      'function hold(value: int): int { return value; } console.log(hold(3.75)); console.log(hold(NaN)); console.log(hold(Infinity)); const value: unknown = 5.75; console.log(hold(value as int));',
    expected: '3\n0\n0\n5\n',
    signature: /CallableObject<long long\(long long\)>/
  },
  {
    // An i32 counter advances through a widening view of its cell; the loop
    // must still be recognized as dense, with int32 index math.
    name: 'narrow-counter-keeps-dense-window',
    source: `function scale(source: Uint16Array, target: Uint32Array, count: i32) {
        for (let x: i32 = 0; x < count; x++) { const c: i32 = source[x]; target[x] = c * 3; }
      }
      const source = new Uint16Array(4); const target = new Uint32Array(4);
      for (let i = 0; i < 4; i++) source[i] = i + 1;
      scale(source, target, 4);
      console.log(target[0], target[3]);`,
    expected: '3 12\n',
    signature: /gea_dense_ok_0 = gea::denseIndexWindow[\s\S]*wrappingMultiply<std::int32_t>/,
    noBoxing: true
  },
  {
    name: 'ordinary-brand',
    source:
      'declare const ordinaryBrand: unique symbol; type Label = number & { readonly [ordinaryBrand]?: never }; function hold(value: Label): Label { return value; } console.log(hold(3.75));',
    expected: '3.75\n',
    signature: /CallableObject<double\(double\)>/
  }
]

// Each scenario builds its own executable, so shards can run side by side:
// `--shard=1/4`, or name the scenarios to run.
const names = process.argv.slice(2).filter((argument) => !argument.startsWith('--'))
const [shard, shards] = (process.argv.find((argument) => argument.startsWith('--shard='))?.slice(8) ?? '1/1').split('/').map(Number)
const unknown = names.filter((name) => !scenarios.some((scenario) => scenario.name === name))
assert.deepEqual(unknown, [], 'no scenario has this name')
assert.ok(shard >= 1 && shard <= shards, '--shard=I/N counts from 1')
const selected = scenarios.filter((scenario, n) => (names.length === 0 || names.includes(scenario.name)) && n % shards === shard - 1)

for (const scenario of selected) {
  const result = compile({
    rootFileNames: [entry, declarationFileName],
    projectFileName: null,
    includeIr: true,
    plugins: [plugin],
    sourceOverlay: new Map([
      [entry, scenario.source],
      [declarationFileName, aliases]
    ])
  })
  assert.equal(result.diagnostics.planClean, true, `${scenario.name}: ${JSON.stringify(result.diagnostics)}`)
  assert.ok(result.source, `${scenario.name}: missing generated source ${JSON.stringify(result.emissionRefusals)}`)
  assert.deepEqual(result.emissionRefusals, [], scenario.name)
  assert.match(result.source, scenario.signature, scenario.name)
  if (scenario.forbidden) assert.doesNotMatch(result.source, scenario.forbidden, scenario.name)
  assert.doesNotMatch(result.source, /_integral/)
  if (scenario.noBoxing) {
    assert.equal(result.dynamicFallback.valueCount, 0)
    assert.doesNotMatch(result.source, /gea::Value::box/)
  }
  if (scenario.noDuplicates) {
    const tick = result.irBodies.find((body) => body.functionName === 'tick')
    assert.ok(tick)
    assert.match(result.source, new RegExp(`void ${cppBodyName(tick.sourceOwner)}\\(long long`))
  }
  if (scenario.name === 'ambient-inferred-callback') assert.doesNotMatch(result.source, /CallableObject<void\(double\)>/)
  const executable = resolve(root, 'measurements', `declared-integer-contracts-${scenario.name}${executableSuffix}`)
  execFileSync(
    'clang++',
    [
      '-std=c++20',
      ...nativeOptimization('correctness'),
      '-fsanitize=address,undefined',
      '-fno-sanitize-recover=all',
      ...sanitizerArguments,
      `-I${resolve(root, 'src/targets/cpp/runtime')}`,
      '-x',
      'c++',
      '-',
      '-o',
      executable
    ],
    {
      input: `${result.source}\n${scenario.host ?? ''}\nint main() { __gea_top_level(); ${scenario.postlude ?? ''} }`,
      env: { ...process.env, TMPDIR: resolve(root, 'measurements') },
      // An -O2 sanitizer build of the whole runtime header takes well under a
      // minute alone, but the release suite runs it beside hundreds of other
      // compiles and it passed 180 s there; the bound only catches a hang.
      timeout: 900_000
    }
  )
  // Windows opens a C++ program's stdout in text mode, so its `\n` arrives as `\r\n`.
  const printed = execFileSync(executable, [], { encoding: 'utf8', timeout: 30_000, env: sanitizerEnvironment() })
  assert.equal(printed.replaceAll('\r\n', '\n'), scenario.expected, scenario.name)
  console.log(`${scenario.name}: passed`)
}
