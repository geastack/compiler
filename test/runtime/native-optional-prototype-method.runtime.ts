// A read on an optional structural hook must preserve prototype identity
// across reads and still pass the logical receiver on each invocation.
interface Hook {
  name: string
  load?(index: number): Promise<number> | null | undefined
}

class IndexedHook implements Hook {
  name: string
  constructor(name: string) {
    this.name = name
  }
  load(index: number): Promise<number> | null {
    return index < 0 ? null : Promise.resolve(this.name.length + index)
  }
}
class AbsentHook implements Hook {
  name = 'absent'
}

async function runHooks(): Promise<void> {
  const handlers: Hook[] = [new AbsentHook(), new IndexedHook('blue'), new IndexedHook('pinkish')]
  for (const hook of handlers) {
    const load = hook.load
    console.log(hook.name, load === undefined, load === hook.load)
    const result = hook.load && hook.load(3)
    if (result) console.log(await result, hook.load?.(-1) === null)
  }
  console.log(handlers[1]!.load === handlers[2]!.load)
}

void runHooks()

//! expect: absent true true
//! expect: blue false true
//! expect: 7 true
//! expect: pinkish false true
//! expect: 10 true
//! expect: true
