//! expect: 2
//! expect: 7
//! expect: true 5
function streams(offset: number) {
  class First {
    push(chunk: Uint8Array, final?: boolean) {
      console.log(chunk.length)
    }
  }
  class Second {
    push(chunk: Uint8Array, final?: boolean) {
      console.log(chunk.length + offset)
    }
    flush(sync?: boolean) {
      console.log(sync, offset)
    }
  }
  interface Stream {
    push(chunk: Uint8Array, final?: boolean): void
    flush?(sync?: boolean): void
  }
  function run(stream: Stream) {
    stream.push(new Uint8Array(2), true)
    if (stream.flush) stream.flush(true)
  }
  run(new First())
  run(new Second())
}
streams(5)
