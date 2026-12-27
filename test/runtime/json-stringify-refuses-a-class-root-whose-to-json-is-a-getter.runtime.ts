// `as any` does not box a class instance, so the root keeps the class writer,
// which renders only a toJSON method. A getter must be read before
// SerializeJSONProperty (ECMA-262 25.5.2.2) can call what it returns, so the
// call is refused rather than written as {}. Node prints {"n":3}.
class Payload {
  n = 3
}
class Hook {
  get toJSON() {
    return () => new Payload()
  }
}
console.log(JSON.stringify(new Hook() as any))

//! expect-refusal: answers toJSON, which SerializeJSONProperty calls before writing
