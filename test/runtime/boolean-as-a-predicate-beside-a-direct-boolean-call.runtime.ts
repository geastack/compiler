type Matcher = (values: Record<string, string | undefined>, wildcard: string[] | undefined) => false | { params: string }
const matchers: (Matcher | undefined)[] = [undefined, (values) => ({ params: values['a'] ?? '' })]
const labelOf = (on: boolean): string | undefined => (on ? 'x' : undefined)
console.log(Boolean(labelOf(false)), matchers.some(Boolean), [undefined, undefined].some(Boolean))
//! expect: false true false
export {}
//! emitted-lacks: bool(gea::Value)
