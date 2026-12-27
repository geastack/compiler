export {}
interface Attributes {
  ids: Record<string, number | string>
  values: (number | string | boolean)[]
}
const attributes = JSON.parse('{"ids":{"color":5,"normal":"N"},"values":[true,"text",4]}') as Attributes
console.log(attributes.ids.color, attributes.ids.normal, attributes.values[0], attributes.values[1], attributes.values[2])
console.log(JSON.stringify(attributes))
//! expect: 5 N true text 4
//! expect: {"ids":{"color":5,"normal":"N"},"values":[true,"text",4]}
