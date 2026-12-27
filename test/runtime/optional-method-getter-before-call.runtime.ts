// A successful guard does not license reusing the first read or skipping
// argument evaluation if the next read no longer returns a callable.
interface Hook {
  read?(size: number): Promise<ArrayBuffer>
}

class ChangingHook {
  count = 0

  get read(): Hook['read'] {
    this.count++
    if (this.count === 2) return undefined
    return (size: number) => Promise.resolve(new ArrayBuffer(size))
  }
}

function callHook(hook: Hook | ChangingHook): void {
  let effects = 0
  try {
    hook.read && hook.read(++effects)
  } catch (error) {
    console.log(error instanceof TypeError, effects)
  }
}

const changing = new ChangingHook()
callHook(changing)
console.log(changing.count)

//! expect: true 1
//! expect: 2
