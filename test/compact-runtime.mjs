import { nativeOptimization } from '../scripts/native-optimization.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { executableSuffix } from './executable-suffix.mjs'

const root = resolve(import.meta.dirname, '..')
const cxx = process.env.CXX || 'clang++'
const include = `-I${resolve(root, 'src/targets/cpp/runtime')}`
const binary = resolve(root, `dist/compact-runtime-test${executableSuffix}`)
const peer =
  '#include "gea_runtime.h"\nextern "C" const void* floorIdentityFromPeer() { return gea::host::Math::floor.identified().functionObjectIdentity().get(); }\n'
for (const compact of [false, true]) {
  for (const name of [
    'host-builtin-constants',
    'callable-identity-lazy',
    'native-expando-reclaim',
    'allocation-cycle-safepoint',
    'owned-upcast'
  ]) {
    execFileSync(
      cxx,
      [
        '-std=c++20',
        ...nativeOptimization('allocation'),
        '-g',
        '-fsanitize=address,undefined',
        '-DGEA_PROFILE_ALLOCATIONS=1',
        ...(compact ? ['-DGEA_RUNTIME_COMPACT_CODE=1', '-DGEA_RUNTIME_COMPACT_ALLOCATION=1', '-fsized-deallocation'] : []),
        ...(name === 'host-builtin-constants' ? ['-DGEA_HOST_BUILTIN_PEER=1'] : []),
        include,
        resolve(root, 'test/runtime', `${name}.cpp`),
        ...(name === 'host-builtin-constants' ? ['-x', 'c++', '-'] : []),
        '-o',
        binary
      ],
      name === 'host-builtin-constants' ? { input: peer, stdio: ['pipe', 'inherit', 'inherit'] } : { stdio: 'inherit' }
    )
    execFileSync(binary, { stdio: 'inherit' })
    console.log(`${name}: ASan/UBSan passed (${compact ? 'compact' : 'normal'})`)
  }
}

// Compile from stdin so the probes need no generated source file.
// A Windows executable carries no symbol table for nm to read; the linker's
// map lists what the link kept, under Microsoft-mangled names.
const windows = process.platform === 'win32'
const linkMap = `${binary}.map`
const linkedSymbols = (body) => {
  execFileSync(
    cxx,
    [
      '-std=c++20',
      ...nativeOptimization('size'),
      '-ffunction-sections',
      '-fdata-sections',
      ...(process.platform === 'darwin' ? ['-Wl,-dead_strip'] : windows ? ['-Wl,/opt:ref', `-Wl,/map:${linkMap}`] : ['-Wl,--gc-sections']),
      include,
      '-x',
      'c++',
      '-',
      '-o',
      binary
    ],
    {
      input: `#include "gea_runtime.h"\nint main(int argc, char** argv) { (void)argc; (void)argv; ${body} }\n`,
      stdio: ['pipe', 'inherit', 'inherit']
    }
  )
  execFileSync(binary, { stdio: 'inherit' })
  return windows ? readFileSync(linkMap, 'utf8') : execFileSync('nm', ['-C', binary], { encoding: 'utf8', maxBuffer: 1 << 28 })
}

// A math-free program must not retain builtin thunks merely by including the
// runtime.
assert.doesNotMatch(linkedSymbols('return 0;'), windows ? /\?\w+_invoke@detail@Math@host@gea@@/ : /gea::host::Math::detail::\w+_invoke/)
console.log('Unused Math thunks: absent from linked program')

// `replace` on a value of unknown type accepts a RegExp, but a program that
// never constructs one must not carry `std::regex` for it.
const replaceDynamic = (pattern) => `
  using gea::Value;
  const Value text = Value::box(Value::Tag::String, std::string(argc > 9 ? argv[1] : "tide"));
  const Value replaced = text.getProperty(gea::PropertyKey::string("replace"))
    .callWithReceiver(text, {${pattern}, Value::box(Value::Tag::String, std::string("r"))});
  return replaced.as<std::string>() == "ride" ? 0 : 1;`
const engine = windows ? /cachedStdRegex@Pattern@regex/ : /regex::Pattern::cachedStdRegex\(/
assert.doesNotMatch(linkedSymbols(replaceDynamic('Value::box(Value::Tag::String, std::string("t"))')), engine)
assert.match(linkedSymbols(replaceDynamic('Value::box(Value::Tag::Object, gea::makeRef<gea::runtime::regex::Pattern>("^t"))')), engine)
console.log('std::regex: linked only by a program that constructs a RegExp')
