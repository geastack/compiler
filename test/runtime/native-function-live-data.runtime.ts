//! expect: first:undefined/next:one/one
//! expect: first:undefined/next:two/two
//! emitted-has: readNativeData<
//! emitted-lacks: callableDynamicGet
//! emitted-lacks: callableDynamicSet

export {}

// Each invocation allocates its own Function. The inner read sees the
// current table even though the outer frame installs a statically typed string.
function run(label: string) {
  function foo(s: string) {
    return s + foo.bar
  }
  const before = foo('first:')
  foo.bar = label
  return before + '/' + foo('next:') + '/' + foo.bar
}
console.log(run('one'))
console.log(run('two'))
