import { nativeOptimization } from '../scripts/native-optimization.mjs'
import { executableSuffix } from './executable-suffix.mjs'
import { sanitizerArguments, sanitizerEnvironment } from './sanitizer.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { compile } from '../dist/compiler.js'
import { cppBodyName } from '../dist/targets/cpp/types.js'

const root = resolve(import.meta.dirname, '..')
const fixture = resolve(root, 'test/runtime/conditional-callable-arm-absorbed-by-the-binding-union.runtime.ts')

const encode = { name: 'Encode', type: '(value: string) => string', signature: 'std::string(std::string)' }
const fromFlag = { name: 'FromFlag', type: '(value: boolean) => string', signature: 'std::string(bool)' }

const programOf = (first, second) => `type ${first.name} = ${first.type}
type ${second.name} = ${second.type}
interface Options {
  encode?: ${first.name} | ${second.name} | false
}
const escapeAny = (value: string | number | boolean): string => \`[\${value}]\`
function choose(options: Options = {}): ${first.name} | ${second.name} | false {
  const encode = options.encode === undefined ? escapeAny : options.encode
  return encode
}
function baseline(options: Options = {}): ${first.name} | ${second.name} | false {
  return options.encode === undefined ? false : options.encode
}
console.log(choose() === escapeAny, baseline() === false)
export {}
`

const scenarios = [
  { name: 'encode-first', first: encode, second: fromFlag, expected: 'true true\nstd::string(std::string) [a b]\nadapter allocations 0\n' },
  { name: 'flag-first', first: fromFlag, second: encode, expected: 'true true\nstd::string(bool) [true]\nadapter allocations 0\n' }
]

const destinations = []
for (const scenario of scenarios) {
  const result = compile({
    rootFileNames: [fixture],
    projectFileName: null,
    includeIr: true,
    sourceOverlay: new Map([[fixture, programOf(scenario.first, scenario.second)]])
  })
  assert.ok(result.source, `${scenario.name}: ${JSON.stringify(result.refusals)}`)
  assert.deepEqual(result.emissionRefusals, [], scenario.name)
  const destination = `gea::TaggedUnion<bool, gea::CallableObject<${scenario.first.signature}>, gea::CallableObject<${scenario.second.signature}>>`
  assert.ok(result.source.includes(`= ${destination};`), `${scenario.name}: destination ${destination} not emitted`)
  destinations.push(destination)
  const choose = result.irBodies.find((body) => body.functionName === 'choose')
  assert.ok(choose, `${scenario.name}: no body for choose`)
  const baseline = result.irBodies.find((body) => body.functionName === 'baseline')
  assert.ok(baseline, `${scenario.name}: no body for baseline`)
  const executable = resolve(root, 'measurements', `absorbed-callable-arm-${scenario.name}${executableSuffix}`)
  execFileSync(
    'clang++',
    [
      '-std=c++20',
      ...nativeOptimization('correctness'),
      '-fsanitize=address,undefined',
      '-fno-sanitize-recover=all',
      '-DGEA_RUNTIME_COMPACT_ALLOCATION=1',
      '-fsized-deallocation',
      ...sanitizerArguments,
      `-I${resolve(root, 'src/targets/cpp/runtime')}`,
      '-x',
      'c++',
      '-',
      '-o',
      executable
    ],
    {
      input: `${result.source}
static std::size_t allocations = 0;
void* operator new(std::size_t size) {
  ++allocations;
  if (void* block = std::malloc(size == 0 ? 1 : size)) return block;
  throw std::bad_alloc();
}
void operator delete(void* block) noexcept { std::free(block); }
void operator delete(void* block, std::size_t) noexcept { std::free(block); }
#if defined(_WIN32)
static void* alignedBlock(std::size_t align, std::size_t bytes) { return _aligned_malloc(bytes, align); }
static void alignedFree(void* block) { _aligned_free(block); }
#else
static void* alignedBlock(std::size_t align, std::size_t bytes) {
  void* block = nullptr;
  return posix_memalign(&block, align, bytes) == 0 ? block : nullptr;
}
static void alignedFree(void* block) { std::free(block); }
#endif
void* operator new(std::size_t size, std::align_val_t alignment) {
  ++allocations;
  const std::size_t bytes = size < sizeof(void*) ? sizeof(void*) : size;
  const std::size_t align = static_cast<std::size_t>(alignment) < sizeof(void*) ? sizeof(void*) : static_cast<std::size_t>(alignment);
  if (void* block = alignedBlock(align, bytes)) return block;
  throw std::bad_alloc();
}
void operator delete(void* block, std::align_val_t) noexcept { alignedFree(block); }
void operator delete(void* block, std::size_t, std::align_val_t) noexcept { alignedFree(block); }
template <typename Select> std::size_t allocationsOf(Select select) {
  select();
  const std::size_t before = allocations;
  for (int round = 0; round < 100; ++round) select();
  return allocations - before;
}
template <typename Callable> void invokeArm(const Callable& callable, const char* signature) {
  if constexpr (std::is_invocable_v<const Callable&, std::string>) std::printf("%s %s\\n", signature, callable(std::string("a b")).c_str());
  else std::printf("%s %s\\n", signature, callable(true).c_str());
}
int main() {
  __gea_top_level();
  const auto chosen = ${cppBodyName(choose.sourceOwner)}({});
  if (chosen.template is<1>()) invokeArm(chosen.template get<1>(), "${scenario.first.signature}");
  else if (chosen.template is<2>()) invokeArm(chosen.template get<2>(), "${scenario.second.signature}");
  else return 2;
  const auto adapted = allocationsOf([] { (void)${cppBodyName(choose.sourceOwner)}({}); });
  const auto direct = allocationsOf([] { (void)${cppBodyName(baseline.sourceOwner)}({}); });
  std::printf("adapter allocations %lld\\n", static_cast<long long>(adapted) - static_cast<long long>(direct));
  return 0;
}
`,
      env: { ...process.env, TMPDIR: resolve(root, 'measurements') },
      timeout: 900_000
    }
  )
  const printed = execFileSync(executable, [], { encoding: 'utf8', timeout: 30_000, env: sanitizerEnvironment() })
  assert.equal(printed.replaceAll('\r\n', '\n'), scenario.expected, scenario.name)
  console.log(`${scenario.name}: passed`)
}
assert.notEqual(destinations[0], destinations[1])
