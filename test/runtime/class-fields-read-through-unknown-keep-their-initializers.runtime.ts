export {}
class User {
  id = 1
  name = 'ada'
}
const users = [new User()]
const viaAny = (value: any): string => JSON.stringify(value)
const viaList = (values: readonly unknown[]): string => JSON.stringify(values)
const widened = (): unknown[] => users
console.log('any ' + viaAny(new User()))
console.log('list ' + viaList(users))
for (const user of widened()) console.log('return ' + JSON.stringify(user))
//! expect: any {"id":1,"name":"ada"}
//! expect: list [{"id":1,"name":"ada"}]
//! expect: return {"id":1,"name":"ada"}
