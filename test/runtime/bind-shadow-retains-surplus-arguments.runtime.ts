class Log {
  format(label: string): string {
    return label
  }

  bindFormat(): () => string {
    // @ts-expect-error JavaScript passes surplus arguments to an own bind method.
    return this.format.bind(this, 'bound', 42)
  }
}

function patch(target: any, key: string): void {
  target[key].bind = (_receiver: unknown, label: string, extra: number) => () => label + ':' + extra
}

const log = new Log()
console.log(log.bindFormat()())
patch(log, 'format')
console.log(log.bindFormat()())
//! expect: bound
//! expect: bound:42
