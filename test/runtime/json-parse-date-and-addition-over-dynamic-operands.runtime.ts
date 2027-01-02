export {}
const row = (): any => JSON.parse('{"data":"{\\"k\\":5}","at":"2026-01-02T00:00:00Z","ms":1000,"a":1,"b":2,"s":"x","nil":null}')
const attempt = (label: string, read: () => unknown): void => {
  try {
    console.log(label + '=' + String(read()))
  } catch (error) {
    console.log(label + ' ' + (error as Error).name)
  }
}
attempt('json', () => JSON.parse(row().data).k)
attempt('json-cast', () => JSON.parse(row().data as string).k)
attempt('json-null', () => JSON.parse(row().nil))
attempt('json-bad', () => JSON.parse(row().s))
attempt('json-reviver', () => JSON.parse(row().data, (_key: string, value: any): any => (value === 5 ? 6 : value)).k)
attempt('date', () => new Date(row().at).getTime())
attempt('date-cast', () => new Date(row().at as string).getTime())
attempt('date-number', () => new Date(row().ms).getTime())
attempt('date-null', () => new Date(row().nil).getTime())
attempt('date-copy', () => {
  const source: any = new Date(5)
  const copy = new Date(source)
  copy.setTime(9)
  return (source as Date).getTime() + ',' + copy.getTime()
})
attempt('add', () => (row().a as number) + (row().b as number))
attempt('add-any', () => row().a + row().b)
attempt('add-string', () => (row().s as string) + (row().at as string))
attempt('add-mixed', () => row().s + row().a)
//! expect: json=5
//! expect: json-cast=5
//! expect: json-null=null
//! expect: json-bad SyntaxError
//! expect: json-reviver=6
//! expect: date=1767312000000
//! expect: date-cast=1767312000000
//! expect: date-number=1000
//! expect: date-null=0
//! expect: date-copy=5,9
//! expect: add=3
//! expect: add-any=3
//! expect: add-string=x2026-01-02T00:00:00Z
//! expect: add-mixed=x1
