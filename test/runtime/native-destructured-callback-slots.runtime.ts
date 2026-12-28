//! expect: x y z
//! expect: a b
//! emitted-lacks: ArrayObject<gea::Value>
export {}

interface Owner {
  echo(text: string): string
}
interface Handler {
  (this: Owner, text: string): string
}
type Plain = (text: string) => string

function invoke() {
  const handlers: [Plain, Handler] = [(text) => text, (text) => text]
  const direct: Owner = { echo: handlers[1] }
  const [plain, handler]: [Plain, Handler] = [
    (text) => text,
    function (text) {
      return text
    }
  ]
  const copied: Owner = { echo: handler }
  const [fresh]: Handler[] = [(text) => text]
  const fromArray: Owner = { echo: fresh! }
  console.log(plain(direct.echo('x')), copied.echo('y'), fromArray.echo('z'))
  let first: Plain
  let second: Handler
  ;[first, second] = [
    function (text) {
      return text
    },
    function (text) {
      return text
    }
  ]
  const assigned: Owner = { echo: second }
  console.log(first('a'), assigned.echo('b'))
}
invoke()
