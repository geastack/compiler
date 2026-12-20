interface Address {
  host: string
  port: number
}

class Listener {
  bound = 0
  address(): Address | null {
    return this.bound === 0 ? null : { host: 'localhost', port: this.bound }
  }
}

const listener = new Listener()
//! expect: null {"address":null} [null]
console.log(JSON.stringify(listener.address()), JSON.stringify({ address: listener.address() }), JSON.stringify([listener.address()]))
listener.bound = 80
//! expect: {"host":"localhost","port":80}
console.log(JSON.stringify(listener.address()))
