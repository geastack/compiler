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

for (const scenario of scenarios) {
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
  assert.ok(result.source, `${scenario.name}: missing generated source`)
  assert.deepEqual(result.emissionRefusals, [], scenario.name)
  assert.match(result.source, scenario.signature, scenario.name)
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
