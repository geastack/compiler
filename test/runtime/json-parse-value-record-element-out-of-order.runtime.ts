// A `T[]` whose element type nothing writes, compares by identity or reaches
// dynamically is carried by value (`value-records.ts`): each element is a
// struct in the array's own storage, not a `Ref` allocation. A document that
// lists an element's keys out of declared order made the reader note the
// creation order on that storage as if it were a block, and the runtime read a
// refcount header that is not there (a LoadProhibited on an ESP32-S3).
interface Todo {
  text: string
  timestamp: string
  done: boolean
}

interface TodosBox {
  v: Todo[]
}

const box = JSON.parse('{"v":[{"text":"a","done":true,"timestamp":"b"},{"done":false,"timestamp":"d","text":"c"}]}') as TodosBox
for (const todo of box.v) console.log(`${todo.text} ${todo.timestamp} ${todo.done}`)

// A record the program enumerates is a shared handle, and keeps the document's order.
interface Entry {
  name: string
  size: number
}

const entry = JSON.parse('{"size":3,"name":"x"}') as Entry
console.log(Object.keys(entry).join(','), entry.name, entry.size)
//! expect: a b true
//! expect: c d false
//! expect: size,name x 3
//! emitted-has: gea::ArrayObject<gea_record_type_
//! emitted-has: noteNativeIndexKeyCreated(&out, gea::PropertyKey::string("name"))
//! emitted-lacks: noteNativeIndexKeyCreated(&out, gea::PropertyKey::string("timestamp"))
