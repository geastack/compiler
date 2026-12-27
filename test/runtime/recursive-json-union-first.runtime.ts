//! expect: {"config":[false,null,[1,2],{"text":"ok"}]}
//! expect: [{"a":[true]}]
// The first native result is the union. Neither recursive container has
// already been derived through a separate object or array declaration.
type Value = null | boolean | number | string | Value[] | { [key: string]: Value }
function parseValue(text: string): Value {
  const parsed = JSON.parse(text) as Value
  return parsed
}
console.log(JSON.stringify(parseValue('{"config":[false,null,[1,2],{"text":"ok"}]}')))
console.log(JSON.stringify(parseValue('[{"a":[true]}]')))
