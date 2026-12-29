//! expect: foobar/baz/true/true/owner
class Endpoint {
  label = 'owner'
  echo(value: string) {
    return value
  }
  read(value = this.label) {
    return value
  }
}

const endpoint = new Endpoint()
const second = new Endpoint()
const bare: (this: any, s: string) => string = endpoint.echo
const holder = { echo: endpoint.echo }
console.log(
  bare('foo') +
    holder.echo('bar') +
    '/' +
    endpoint.echo('baz') +
    '/' +
    (holder.echo === endpoint.echo) +
    '/' +
    (second.echo === holder.echo) +
    '/' +
    endpoint.read()
)
