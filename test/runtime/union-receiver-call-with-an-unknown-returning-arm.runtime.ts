//! expect: got 2
//! expect: got 4

// A call through a union receiver whose arms return `void` and `unknown`:
// the checker selects one union signature returning `unknown`, and the
// arms' joined result `undefined | unknown` is that same `unknown`. Publishing
// the join beside the selected signature was two answers for one call.
interface Tex {
  id: number
}
class A {
  load(url: string, onLoad: (t: Tex) => void, onProgress?: (e: number) => void, onError?: (e: Error) => void): void {
    onLoad({ id: url.length })
    if (onProgress && onError) onError(new Error('x'))
  }
}
interface H {
  load(url: string, onLoad: (t: Tex) => void, onProgress: undefined, onError: (e: Error) => void): unknown
}
const h: H = {
  load(url, onLoad) {
    onLoad({ id: url.length * 2 })
    return 1
  }
}
function run(loader: A | H): void {
  loader.load(
    'uu',
    function (data: Tex) {
      console.log('got', data.id)
    },
    undefined,
    (e) => console.log(e.message)
  )
}
run(new A())
run(h)
