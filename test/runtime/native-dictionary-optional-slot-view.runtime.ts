//! expect: 4
//! expect: 9
interface Holder {
  data?: Record<string, { value: unknown }>
}
interface Entry {
  value: number | boolean
}
class Table {
  info: Holder = {}
}
const table = new Table()
const count = { value: 4 },
  flag = { value: false }
const fields = { count, flag }
table.info.data = fields
const shared: Record<string, Entry> = {}
Object.assign(shared, fields)
function inspect(holder: Holder) {
  console.log(holder.data!.count!.value)
}
inspect(table.info)
shared.count!.value = 9
inspect(table.info)
