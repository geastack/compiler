// A class without the optional hook supplies undefined. Keep the receiver of
// a present method even when no boxed Function adapter can express its result.
interface LoaderHook {
  name: string
  read?(size: number): Promise<ArrayBuffer> | null | undefined
}

class BufferHook implements LoaderHook {
  name = 'buffer'
  read(size: number): Promise<ArrayBuffer> | null {
    if (size === 0) return null
    return Promise.resolve(new ArrayBuffer(this.name.length + size))
  }
}

class FallbackHook implements LoaderHook {
  name = 'fallback'
  read(size: number): Promise<ArrayBuffer> {
    return Promise.resolve(new ArrayBuffer(size))
  }
}

class NoHook implements LoaderHook {
  name = 'none'
}

async function testHooks(): Promise<void> {
  const handlers: LoaderHook[] = [new NoHook(), new BufferHook(), new FallbackHook()]
  for (const handler of handlers) {
    const value = handler.read && handler.read(4)
    if (value) console.log(handler.name, (await value).byteLength)
    else console.log(handler.name, value === undefined)
  }
}

void testHooks()

//! expect: none true
//! expect: buffer 10
//! expect: fallback 4
