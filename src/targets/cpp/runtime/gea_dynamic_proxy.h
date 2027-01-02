// SPDX-License-Identifier: Apache-2.0
#pragma once

// Adapted from compiler-v1's value_12_proxy_object_internal_ops.h: retain the
// target, handler, receiver, and invariant checks across every boxed boundary.
namespace gea {

struct DynamicProxy {
  Value target;
  Value handler;
  bool revoked = false;
  friend void geaTraceRefs(const DynamicProxy& value, detail::RefVisitor& visitor) {
    detail::traceRefs(value.target, visitor);
    detail::traceRefs(value.handler, visitor);
  }
};

inline bool isObjectValue(const Value& value) {
  return value.tag() == Value::Tag::Object || value.tag() == Value::Tag::Function;
}

inline Value Value::proxy(Value target, Value handler) {
  if (!isObjectValue(target) || !isObjectValue(handler))
    host::throwRuntimeError("TypeError", "Proxy target and handler must be objects");
  Value value;
  value.tag_ = target.tag();
  value.proxy_ = true;
  value.held_ = gea::makeRef<DynamicProxy>(DynamicProxy{std::move(target), std::move(handler), false});
  return value;
}

inline const DynamicProxy& Value::proxyState() const {
  if (!proxy_) host::throwRuntimeError("TypeError", "Expected a Proxy");
  const auto& state = *gea::refStaticCast<DynamicProxy>(held_);
  if (state.revoked) host::throwRuntimeError("TypeError", "Operation on a revoked Proxy");
  return state;
}

inline void Value::revokeProxy() {
  if (!proxy_) host::throwRuntimeError("TypeError", "Expected a Proxy");
  auto& state = *gea::refStaticCast<DynamicProxy>(held_);
  state.revoked = true;
  state.target = Value();
  state.handler = Value();
}

inline bool Value::isArrayPayload() const {
  return proxy_ ? proxyState().target.isArrayPayload() : metadata_->array;
}

enum class ToPrimitiveHint { Default, Number, String };

inline const char* toPrimitiveHintText(ToPrimitiveHint hint) {
  switch (hint) {
    case ToPrimitiveHint::Default: return "default";
    case ToPrimitiveHint::Number: return "number";
    case ToPrimitiveHint::String: return "string";
  }
  return "default";
}

inline Value ordinaryToPrimitive(const Value& value, ToPrimitiveHint hint) {
  const char* first = hint == ToPrimitiveHint::String ? "toString" : "valueOf";
  const char* second = hint == ToPrimitiveHint::String ? "valueOf" : "toString";
  for (const char* name : {first, second}) {
    const PropertyKey key = PropertyKey::string(name);
    const bool isToString = name[0] == 't';
    // A native callable's inherited Function.prototype.toString is one real
    // operation but is not modeled as a boxed callable. Keep its source fact
    // at this boundary; an own replacement still wins through the ordinary
    // property path below.
    const Ref<DynamicObject>& functionProperties = value.functionProperties();
    if (!value.isProxy() && value.tag() == Value::Tag::Function && isToString &&
        (!functionProperties || functionProperties->ownProperty(key) == nullptr))
      return Value::box(Value::Tag::String, value.functionSourceText());
    const bool present = value.hasProperty(key);
    if (!present && isToString &&
        (value.isDynamicObject() || value.isProxy() || value.isDynamicDictionaryPayload() ||
         (value.isNativeFieldPayload() && !value.isArrayPayload()))) {
      const Value tag = value.getProperty(PropertyKey::symbol(wellKnownSymbol(detail::WellKnownSymbol::ToStringTag)));
      const std::string tagText = tag.tag() == Value::Tag::String ? tag.as<std::string>() : std::string("Object");
      return Value::box(Value::Tag::String, std::string("[object ") + tagText + "]");
    }
    if (!present) continue;
    const Value method = value.getProperty(key);
    if (method.tag() != Value::Tag::Function) continue;
    const Value result = method.callWithReceiver(value, {});
    if (!isObjectValue(result)) return result;
  }
  host::throwRuntimeError("TypeError", "Cannot convert object to primitive value");
}

/**
 * ToPrimitive of a boxed typed array, which is always its ToString.
 *
 * A typed array is a native carrier with no dynamic property surface: it has no
 * `@@toPrimitive`, its `valueOf` is Object's and returns the object, and
 * nothing a program can do installs either on it. So 7.1.1 lands on
 * `%TypedArray%.prototype.toString` for every hint, and that is knowable from
 * the payload type alone -- without it the generic path below asks the box for
 * `@@toPrimitive` and the box, having no field table, refuses by name. A view
 * whose host brand states its own ToString (Node's Buffer) answers with that.
 */
template <typename Element>
inline bool boxedTypedArrayToStringAs(const Value& value, std::string& out) {
  using Handle = gea::Ref<TypedArray<Element>>;
  if (value.payloadType() != detail::payloadTypeTagFor<Handle>()) return false;
  const Handle& view = value.as<Handle>();
  if constexpr (std::is_same_v<Element, std::uint8_t>) {
    if (view) {
      if (const detail::HostViewToString render = detail::hostViewToStringFor(view->hostBrand())) {
        out = render(*view);
        return true;
      }
    }
  }
  out = runtime::array::join(view);
  return true;
}

inline bool boxedTypedArrayToString(const Value& value, std::string& out) {
  if (value.tag() != Value::Tag::Object || value.isProxy()) return false;
  return boxedTypedArrayToStringAs<std::uint8_t>(value, out) || boxedTypedArrayToStringAs<std::int8_t>(value, out) ||
         boxedTypedArrayToStringAs<ClampedUint8>(value, out) || boxedTypedArrayToStringAs<std::int16_t>(value, out) ||
         boxedTypedArrayToStringAs<std::uint16_t>(value, out) || boxedTypedArrayToStringAs<std::int32_t>(value, out) ||
         boxedTypedArrayToStringAs<std::uint32_t>(value, out) || boxedTypedArrayToStringAs<float>(value, out) ||
         boxedTypedArrayToStringAs<double>(value, out);
}

inline Value dynamicToPrimitive(const Value& value, ToPrimitiveHint hint = ToPrimitiveHint::Default) {
  if (!isObjectValue(value)) return value;
  if (std::string text; boxedTypedArrayToString(value, text)) return Value::box(Value::Tag::String, std::move(text));
  const Value exotic = value.getProperty(PropertyKey::symbol(wellKnownSymbol(detail::WellKnownSymbol::ToPrimitive)));
  if (exotic.tag() != Value::Tag::Undefined && exotic.tag() != Value::Tag::Null) {
    if (exotic.tag() != Value::Tag::Function) host::throwRuntimeError("TypeError", "@@toPrimitive is not callable");
    const Value result = exotic.callWithReceiver(value, {Value::box(Value::Tag::String, std::string(toPrimitiveHintText(hint)))});
    if (isObjectValue(result)) host::throwRuntimeError("TypeError", "@@toPrimitive must return a primitive value");
    return result;
  }
  return ordinaryToPrimitive(value, hint);
}

inline std::string dynamicToString(const Value& input) {
  const Value primitive = dynamicToPrimitive(input, ToPrimitiveHint::String);
  if (primitive.tag() == Value::Tag::Symbol) host::throwRuntimeError("TypeError", "Cannot convert a Symbol value to a string");
  return host::detail::toString(primitive);
}

/**
 * ECMA-262 7.1.17 ToString of a string-keyed table (`{ [key: string]: T }`),
 * read off the table itself rather than through a box of it.
 *
 * A table holds only string keys, so it has no `@@toPrimitive` of its own and
 * ToPrimitive(hint string) is OrdinaryToPrimitive (7.1.1.1): `toString`, then
 * `valueOf`, each called when it is callable and answering when it returns a
 * primitive. A table has no prototype of its own -- it is an ordinary object
 * over `Object.prototype` -- so a missing `toString` is
 * `Object.prototype.toString`, whose tag walk (20.1.3.6) answers
 * "[object Object]", and a missing `valueOf` returns the object and is passed.
 *
 * The receiver a stored function is called with is the table as a `Value`:
 * the callee is itself an `any` function whose `this` is dynamic by ABI. A
 * VIEW of another object (`gea::dictionary::aliasOf`) answers with that
 * object's own ToString, `@@toPrimitive` and prototype chain included.
 *
 * A table whose values can hold no callable (`Record<string, number>`) finds
 * no method to call: an own `toString` or `valueOf` key shadows the inherited
 * method with a non-callable, and nothing then yields a primitive.
 */
template <typename V>
inline std::string dictionaryToString(const Ref<Dictionary<V>>& table) {
  if constexpr (std::is_same_v<V, Value>) {
    if (const auto* alias = table->alias()) return dynamicToString(alias->object);
    for (const char* name : {"toString", "valueOf"}) {
      if (!table->has(name)) {
        if (name[0] == 't') return "[object Object]";
        continue;
      }
      const Value method = table->read(name);
      if (method.tag() != Value::Tag::Function) continue;
      const Value result = method.callWithReceiver(Value::box(Value::Tag::Object, table), {});
      if (isObjectValue(result)) continue;
      if (result.tag() == Value::Tag::Symbol) host::throwRuntimeError("TypeError", "Cannot convert a Symbol value to a string");
      return host::detail::toString(result);
    }
  } else {
    if (!table->has("toString")) return "[object Object]";
  }
  host::throwRuntimeError("TypeError", "Cannot convert object to primitive value");
}

inline double dynamicToNumber(const Value& input) {
  const Value value = dynamicToPrimitive(input, ToPrimitiveHint::Number);
  switch (value.tag()) {
    case Value::Tag::Number: return value.as<double>();
    case Value::Tag::Boolean: return value.as<bool>() ? 1 : 0;
    case Value::Tag::Null: return 0;
    case Value::Tag::Undefined: return std::numeric_limits<double>::quiet_NaN();
    case Value::Tag::String: return host::detail::toNumber(value.as<std::string>());
    default: host::throwRuntimeError("TypeError", "Cannot convert this value to a number");
  }
}

inline Ref<runtime::Date> dateFromDynamic(const Value& input) {
  if (host::instanceOfDate(input)) return makeRef<runtime::Date>(input.as<Ref<runtime::Date>>()->ms);
  const Value value = dynamicToPrimitive(input);
  if (value.tag() == Value::Tag::String) return makeRef<runtime::Date>(value.as<std::string>());
  return makeRef<runtime::Date>(dynamicToNumber(value));
}

inline Value dynamicAdd(const Value& left, const Value& right) {
  const Value a = dynamicToPrimitive(left);
  const Value b = dynamicToPrimitive(right);
  if (a.tag() == Value::Tag::Symbol || b.tag() == Value::Tag::Symbol)
    host::throwRuntimeError("TypeError", "Cannot convert a Symbol for addition");
  if (a.tag() == Value::Tag::String || b.tag() == Value::Tag::String)
    return Value::box(Value::Tag::String, host::detail::toString(a) + host::detail::toString(b));
  if (a.tag() == Value::Tag::BigInt && b.tag() == Value::Tag::BigInt)
    return Value::box(Value::Tag::BigInt, a.as<BigInt>() + b.as<BigInt>());
  return Value::box(Value::Tag::Number, dynamicToNumber(a) + dynamicToNumber(b));
}

/**
 * ECMA-262 7.2.13 IsLessThan over two dynamic values: 1 for true, 0 for false
 * and -1 for undefined (a NaN on either side), which each relational operator
 * reads its own way. ToPrimitive with hint Number runs in source order -- the
 * left operand first unless the operator swapped them (`>`, `<=`). Two
 * strings compare by code unit, as the typed string path compares them.
 */
inline int dynamicIsLessThan(const Value& x, const Value& y, bool leftFirst) {
  Value px;
  Value py;
  if (leftFirst) {
    px = dynamicToPrimitive(x, ToPrimitiveHint::Number);
    py = dynamicToPrimitive(y, ToPrimitiveHint::Number);
  } else {
    py = dynamicToPrimitive(y, ToPrimitiveHint::Number);
    px = dynamicToPrimitive(x, ToPrimitiveHint::Number);
  }
  if (px.tag() == Value::Tag::String && py.tag() == Value::Tag::String) return px.as<std::string>() < py.as<std::string>() ? 1 : 0;
  if (px.tag() == Value::Tag::BigInt && py.tag() == Value::Tag::BigInt) return px.as<BigInt>() < py.as<BigInt>() ? 1 : 0;
  if (px.tag() == Value::Tag::BigInt || py.tag() == Value::Tag::BigInt)
    host::throwRuntimeError("TypeError", "comparing a BigInt with another type is not supported through dynamic values");
  const double nx = dynamicToNumber(px);
  const double ny = dynamicToNumber(py);
  if (std::isnan(nx) || std::isnan(ny)) return -1;
  return nx < ny ? 1 : 0;
}

/**
 * ECMA-262 7.2.14 IsLooselyEqual over two dynamic values. Same-type operands
 * compare strictly; `null` and `undefined` equal each other and nothing
 * else; a string meets a number as a number, a boolean as a number, and an
 * object meets a primitive through ToPrimitive. A BigInt meeting another type
 * is refused by name rather than approximated.
 */
inline bool dynamicLooselyEquals(const Value& x, const Value& y) {
  if (x.tag() == y.tag()) return Value::strictEquals(x, y);
  const auto nullish = [](const Value& value) { return value.tag() == Value::Tag::Null || value.tag() == Value::Tag::Undefined; };
  if (nullish(x) || nullish(y)) return nullish(x) && nullish(y);
  if (x.tag() == Value::Tag::Number && y.tag() == Value::Tag::String) return x.as<double>() == host::detail::toNumber(y.as<std::string>());
  if (x.tag() == Value::Tag::String && y.tag() == Value::Tag::Number) return host::detail::toNumber(x.as<std::string>()) == y.as<double>();
  if (x.tag() == Value::Tag::Boolean) return dynamicLooselyEquals(Value::box(Value::Tag::Number, x.as<bool>() ? 1.0 : 0.0), y);
  if (y.tag() == Value::Tag::Boolean) return dynamicLooselyEquals(x, Value::box(Value::Tag::Number, y.as<bool>() ? 1.0 : 0.0));
  const bool xObject = isObjectValue(x);
  const bool yObject = isObjectValue(y);
  if (xObject && !yObject) return dynamicLooselyEquals(dynamicToPrimitive(x), y);
  if (yObject && !xObject) return dynamicLooselyEquals(x, dynamicToPrimitive(y));
  if (x.tag() == Value::Tag::BigInt || y.tag() == Value::Tag::BigInt)
    host::throwRuntimeError("TypeError", "loose equality between a BigInt and another type is not supported through dynamic values");
  return false;
}

inline constexpr const char* dynamicArrayMethodNames[] = {
    "push", "pop", "join", "toString", "map", "filter", "forEach", "slice", "some", "every", "entries", "at"};

inline bool dynamicArrayPrototypeHas(const PropertyKey& key) {
  if (key.isSymbol()) return false;
  std::size_t index = 0;
  if (detail::arrayIndexOfKey(key, index)) return arrayPrototypeObject()->present(index);
  for (const char* name : dynamicArrayMethodNames)
    if (key.text() == name) return true;
  return false;
}

namespace runtime::iterator {
struct ArrayEntryCursor {
  Value source;
  std::uint64_t position = 0;
  friend void geaTraceRefs(const ArrayEntryCursor& cursor, detail::RefVisitor& visitor) {
    detail::traceRefs(cursor.source, visitor);
  }
};

inline Value arrayEntryNext(void* environment) {
  auto& cursor = *static_cast<ArrayEntryCursor*>(environment);
  if (cursor.source.tag() == Value::Tag::Undefined) return result(Value(), true);
  // CreateArrayIterator rereads length each step and uses Get even for holes.
  // Once exhausted, it stays exhausted even if the source later grows.
  const double length = dynamicToNumber(cursor.source.getProperty(PropertyKey::string("length")));
  if (!(static_cast<double>(cursor.position) < std::min(std::floor(length), 9007199254740991.0))) {
    cursor.source = Value();
    return result(Value(), true);
  }
  const auto index = cursor.position++;
  auto pair = makeRef<ArrayObject<Value>>();
  pair->push(Value::box(Value::Tag::Number, static_cast<double>(index)));
  pair->push(cursor.source.getProperty(PropertyKey::string(std::to_string(index))));
  return result(Value::box(Value::Tag::Object, pair), false);
}
}  // namespace runtime::iterator

inline Value dynamicArrayPrototypeGet(const PropertyKey& key, const Value& receiver) {
  if (key.isSymbol()) return Value();
  std::size_t index = 0;
  if (detail::arrayIndexOfKey(key, index)) {
    const auto prototype = arrayPrototypeObject();
    if (!prototype->present(index)) return Value();
    if (prototype->indexedDescriptors && arrayIndexedDescriptorContains(prototype->indexedDescriptors, index))
      return prototype->indexedDescriptors->getWithNativeReceiver(key, NativeCallReceiver::fromValue(receiver));
    return prototype->readElement(index);
  }
  using Args = gea::Ref<ArrayObject<Value>>;
  using Method = CallableObject<Value(Value, Args)>;
  if (key.text() == "at") {
    static const Value method = Value::boxMethod<1>(Method(+[](void*, Value source, Args args) -> Value {
      if (source.tag() == Value::Tag::Null || source.tag() == Value::Tag::Undefined)
        host::throwRuntimeError("TypeError", "Array.prototype.at called on null or undefined");
      // Snapshot length before coercing the argument. Get the live property
      // only for an in-range index, including inherited values at holes.
      const double raw = dynamicToNumber(source.getProperty(PropertyKey::string("length")));
      const double length = raw > 0 ? std::min(std::floor(raw), 9007199254740991.0) : 0;
      const double relative = args->size() ? detail::toIntegerOrInfinity(dynamicToNumber(args->readElement(0))) : 0;
      const double position = relative < 0 ? length + relative : relative;
      if (position < 0 || position >= length) return Value();
      return source.getProperty(PropertyKey::string(std::to_string(static_cast<std::uint64_t>(position))));
    }, nullptr));
    return method;
  }
  if (key.text() == "entries") {
    static const Value method = Value::boxMethod<1>(Method(+[](void*, Value source, Args) -> Value {
      if (source.tag() == Value::Tag::Undefined || source.tag() == Value::Tag::Null)
        host::throwRuntimeError("TypeError", "Array.prototype.entries called on null or undefined");
      CallableObject<Value()> next(&runtime::iterator::arrayEntryNext, packEnvironment(runtime::iterator::ArrayEntryCursor{source}));
      static const Value self = Value::boxMethod<1>(Method(+[](void*, Value iterator, Args) -> Value { return iterator; }, nullptr));
      Value iterator = Value::object();
      iterator.setProperty(PropertyKey::string("next"), Value::box(Value::Tag::Function, next));
      iterator.setProperty(PropertyKey::symbol(wellKnownSymbol(detail::WellKnownSymbol::Iterator)), self);
      return iterator;
    }, nullptr));
    return method;
  }
  if (key.text() == "push") {
    static const Value method = Value::boxMethod<1>(Method(+[](void*, Value receiver, Args args) -> Value {
      double length = dynamicToNumber(receiver.getProperty(PropertyKey::string("length")));
      for (std::size_t i = 0; i < args->size(); ++i) receiver.setProperty(PropertyKey::string(std::to_string(static_cast<std::size_t>(length++))), args->readElement(i));
      receiver.setProperty(PropertyKey::string("length"), Value::box(Value::Tag::Number, length));
      return Value::box(Value::Tag::Number, length);
    }, nullptr));
    return method;
  }
  // Both predicates snapshot length, then check presence and read each live
  // index. Separate template instantiations preserve each method's identity.
  const auto predicate = []<bool Every>() -> Value {
    static const Value method = Value::boxMethod<1>(Method(+[](void*, Value receiver, Args args) -> Value {
      if (receiver.tag() == Value::Tag::Null || receiver.tag() == Value::Tag::Undefined)
        host::throwRuntimeError("TypeError", Every ? "Array.prototype.every called on null or undefined" : "Array.prototype.some called on null or undefined");
      if (receiver.tag() != Value::Tag::Object && receiver.tag() != Value::Tag::Function)
        host::throwRuntimeError("TypeError", Every ? "Native Array.prototype.every does not support primitive wrappers" : "Native Array.prototype.some does not support primitive wrappers");
      const double rawLength = dynamicToNumber(receiver.getProperty(PropertyKey::string("length")));
      const std::uint64_t length = rawLength > 0
          ? static_cast<std::uint64_t>(std::min(std::floor(rawLength), 9007199254740991.0)) : 0;
      const Value callback = args->size() ? args->readElement(0) : Value();
      if (callback.tag() != Value::Tag::Function)
        host::throwRuntimeError("TypeError", "Array callback must be callable");
      const Value thisArg = args->size() > 1 ? args->readElement(1) : Value();
      for (std::uint64_t i = 0; i < length; ++i) {
        const auto index = PropertyKey::string(std::to_string(i));
        if (!receiver.hasProperty(index)) continue;
        const Value item = receiver.getProperty(index);
        const bool passed = host::detail::toBoolean(callback.callWithReceiver(thisArg,
            {item, Value::box(Value::Tag::Number, static_cast<double>(i)), receiver}));
        if (passed != Every) return Value::box(Value::Tag::Boolean, !Every);
      }
      return Value::box(Value::Tag::Boolean, Every);
    }, nullptr));
    return method;
  };
  if (key.text() == "some") return predicate.template operator()<false>();
  if (key.text() == "every") return predicate.template operator()<true>();
  if (key.text() == "pop") {
    static const Value method = Value::boxMethod<1>(Method(+[](void*, Value receiver, Args) -> Value {
      double length = dynamicToNumber(receiver.getProperty(PropertyKey::string("length")));
      Value result;
      if (length > 0) {
        const auto index = PropertyKey::string(std::to_string(static_cast<std::size_t>(--length)));
        result = receiver.getProperty(index);
        if (!receiver.deleteProperty(index)) host::throwRuntimeError("TypeError", "Cannot delete array element");
      }
      receiver.setProperty(PropertyKey::string("length"), Value::box(Value::Tag::Number, length));
      return result;
    }, nullptr));
    return method;
  }
  if (key.text() == "toString" || key.text() == "join" || key.text() == "map" || key.text() == "filter" || key.text() == "forEach" || key.text() == "slice") {
    static const std::map<std::string, Value> methods = [] {
      std::map<std::string, Value> result;
      for (const char* name : {"join", "map", "filter", "forEach", "slice"}) {
        auto callable = Method(+[](void* environment, Value receiver, Args args) -> Value {
          alignas(void*) unsigned char slot[sizeof(void*)];
          const std::string& method = *gea::unpackEnvironment<std::string>(environment, slot);
          const double rawLength = dynamicToNumber(receiver.getProperty(PropertyKey::string("length")));
          const std::size_t length = rawLength > 0 ? static_cast<std::size_t>(std::min(std::floor(rawLength), 9007199254740991.0)) : 0;
          const Value first = args->size() ? args->readElement(0) : Value();
          if (method == "join") {
            const std::string separator = first.tag() == Value::Tag::Undefined ? "," : host::detail::toString(first);
            std::string text;
            for (std::size_t i = 0; i < length; ++i) {
              if (i) text += separator;
              const Value item = receiver.getProperty(PropertyKey::string(std::to_string(i)));
              if (item.tag() != Value::Tag::Undefined && item.tag() != Value::Tag::Null) text += host::detail::toString(item);
            }
            return Value::box(Value::Tag::String, text);
          }
          auto output = gea::makeRef<ArrayObject<Value>>();
          if (method == "slice") {
            const auto bound = [&](const Value& value, std::size_t fallback) {
              if (value.tag() == Value::Tag::Undefined) return fallback;
              const double number = dynamicToNumber(value);
              if (std::isnan(number)) return std::size_t{0};
              const double integer = std::trunc(number);
              return static_cast<std::size_t>(std::clamp(integer < 0 ? static_cast<double>(length) + integer : integer, 0.0, static_cast<double>(length)));
            };
            const std::size_t from = bound(first, 0);
            const std::size_t to = bound(args->size() > 1 ? args->readElement(1) : Value(), length);
            for (std::size_t i = from; i < to; ++i) {
              const auto index = PropertyKey::string(std::to_string(i));
              if (receiver.hasProperty(index)) output->push(receiver.getProperty(index));
              else output->pushHole();
            }
            return Value::box(Value::Tag::Object, output);
          }
          if (first.tag() != Value::Tag::Function) host::throwRuntimeError("TypeError", "Array callback must be callable");
          const Value thisArg = args->size() > 1 ? args->readElement(1) : Value();
          for (std::size_t i = 0; i < length; ++i) {
            const auto index = PropertyKey::string(std::to_string(i));
            if (!receiver.hasProperty(index)) { if (method == "map") output->pushHole(); continue; }
            const Value item = receiver.getProperty(index);
            const Value returned = first.callWithReceiver(thisArg, {item, Value::box(Value::Tag::Number, static_cast<double>(i)), receiver});
            if (method == "map") output->push(returned);
            if (method == "filter" && host::detail::toBoolean(returned)) output->push(item);
          }
          return method == "forEach" ? Value() : Value::box(Value::Tag::Object, output);
        }, gea::packEnvironment<std::string>(std::string(name)));
        result.emplace(name, Value::boxMethod<1>(callable));
      }
      return result;
    }();
    return methods.at(key.text() == "toString" ? "join" : key.text());
  }
  return Value();
}

inline Value dynamicArrayPrototypeGet(const PropertyKey& key) {
  return dynamicArrayPrototypeGet(key, Value());
}

/**
 * `String.prototype`'s methods read off a string the program declared `any`
 * (`name.toLowerCase()` after `name = \`${name}\``). Each is the native
 * string function the typed path already calls, reached through the boxed
 * receiver; the receiver is converted with ToString, which for the string
 * primitive these are read off is the string itself. A method not listed
 * reads `undefined`, so calling it is the language's own TypeError rather
 * than an answer this table invented.
 */
inline Value dynamicStringPrototypeGet(const PropertyKey& key) {
  if (key.isSymbol()) return Value();
  using Args = gea::Ref<ArrayObject<Value>>;
  using Method = CallableObject<Value(Value, Args)>;
  static const std::map<std::string, Value> methods = [] {
    std::map<std::string, Value> result;
    for (const char* name : {"toLowerCase", "toUpperCase", "toLocaleLowerCase", "toLocaleUpperCase", "trim", "trimStart", "trimEnd",
                             "toString", "valueOf", "includes", "startsWith", "endsWith", "indexOf", "slice", "charAt", "replace"}) {
      auto callable = Method(+[](void* environment, Value receiver, Args args) -> Value {
        alignas(void*) unsigned char slot[sizeof(void*)];
        const std::string& method = *gea::unpackEnvironment<std::string>(environment, slot);
        if (receiver.tag() == Value::Tag::Null || receiver.tag() == Value::Tag::Undefined)
          host::throwRuntimeError("TypeError", "String.prototype method called on null or undefined");
        const std::string text = dynamicToString(receiver);
        const Value first = args->size() ? args->readElement(0) : Value();
        const Value second = args->size() > 1 ? args->readElement(1) : Value();
        const auto string = [](std::string value) { return Value::box(Value::Tag::String, std::move(value)); };
        const auto position = [](const Value& value, double fallback) {
          if (value.tag() == Value::Tag::Undefined) return fallback;
          const double number = dynamicToNumber(value);
          return std::isnan(number) ? 0.0 : std::trunc(number);
        };
        if (method == "toLowerCase" || method == "toLocaleLowerCase") return string(runtime::string::toLowerCase(text));
        if (method == "toUpperCase" || method == "toLocaleUpperCase") return string(runtime::string::toUpperCase(text));
        if (method == "trim") return string(runtime::string::trim(text));
        if (method == "trimStart") return string(runtime::string::trimStart(text));
        if (method == "trimEnd") return string(runtime::string::trimEnd(text));
        if (method == "toString" || method == "valueOf") return string(text);
        if (method == "slice") return string(runtime::string::slice(text, position(first, 0.0), position(second, std::numeric_limits<double>::infinity())));
        if (method == "charAt") return string(runtime::string::charAt(text, position(first, 0.0)));
        if (method == "replace") {
          // ECMA-262 22.1.3.19: a RegExp searchValue replaces through its own
          // @@replace, the walk the typed path renders as `replaceByPattern`;
          // any other searchValue and replaceValue are ToString'd, in that
          // order, into the typed path's string/string `replace`. A callable
          // replaceValue has no boxed-callback arm in either native replace,
          // so it is refused by name rather than ToString'd into a wrong answer.
          if (second.tag() == Value::Tag::Function)
            host::throwRuntimeError("TypeError", "String.prototype.replace through a dynamic receiver does not take a callable replaceValue");
          if (host::instanceOfRegExp(first)) {
            const auto& pattern = detail::unboxAs<Ref<runtime::regex::Pattern>>(first, Value::Tag::Object, "String.prototype.replace's RegExp searchValue");
            return string(runtime::string::replaceByPattern(text, *pattern, dynamicToString(second)));
          }
          const std::string searchValue = dynamicToString(first);
          return string(runtime::string::replace(text, searchValue, dynamicToString(second)));
        }
        const std::string needle = dynamicToString(first);
        if (method == "indexOf") return Value::box(Value::Tag::Number, runtime::string::indexOf(text, needle, position(second, 0.0)));
        if (method == "includes") return Value::box(Value::Tag::Boolean, runtime::string::includes(text, needle, position(second, 0.0)));
        if (method == "startsWith") return Value::box(Value::Tag::Boolean, runtime::string::startsWith(text, needle, position(second, 0.0)));
        return Value::box(Value::Tag::Boolean, runtime::string::endsWith(text, needle, position(second, std::numeric_limits<double>::infinity())));
      }, gea::packEnvironment<std::string>(std::string(name)));
      result.emplace(name, Value::boxMethod<1>(callable));
    }
    return result;
  }();
  const auto found = methods.find(key.text());
  return found == methods.end() ? Value() : found->second;
}

/**
 * `Number.prototype`'s methods read off a number the program holds as a
 * dynamic value (`value.toFixed(3)` where `value` came out of a parsed
 * document). Each is the native function the typed path already calls
 * (`toFixed`, `toPrecision`, `toExponential`, `toStringRadix`), reached
 * through the boxed receiver. A method not listed reads `undefined`, so
 * calling it is the language's own TypeError rather than an answer this
 * table invented.
 */
inline Value dynamicNumberPrototypeGet(const PropertyKey& key) {
  if (key.isSymbol()) return Value();
  using Args = gea::Ref<ArrayObject<Value>>;
  using Method = CallableObject<Value(Value, Args)>;
  static const std::map<std::string, Value> methods = [] {
    std::map<std::string, Value> result;
    for (const char* name : {"toFixed", "toPrecision", "toExponential", "toString", "valueOf"}) {
      auto callable = Method(+[](void* environment, Value receiver, Args args) -> Value {
        alignas(void*) unsigned char slot[sizeof(void*)];
        const std::string& method = *gea::unpackEnvironment<std::string>(environment, slot);
        if (receiver.tag() != Value::Tag::Number)
          host::throwRuntimeError("TypeError", "Number.prototype." + method + " requires that 'this' be a Number");
        const double number = detail::unboxAs<double>(receiver, Value::Tag::Number, "Number.prototype method receiver");
        const Value first = args->size() ? args->readElement(0) : Value();
        const bool given = first.tag() != Value::Tag::Undefined;
        const auto string = [](std::string value) { return Value::box(Value::Tag::String, std::move(value)); };
        if (method == "valueOf") return Value::box(Value::Tag::Number, number);
        if (method == "toString") return string(given ? host::detail::toStringRadix(number, dynamicToNumber(first)) : host::detail::toString(number));
        // ECMA-262 21.1.3.5 step 2: an undefined precision is ToString(x).
        if (method == "toPrecision") return string(given ? host::detail::toPrecision(number, dynamicToNumber(first)) : host::detail::toString(number));
        // ECMA-262 21.1.3.3: an undefined fractionDigits is ToIntegerOrInfinity(undefined), 0.
        const double digits = given ? dynamicToNumber(first) : 0.0;
        if (method == "toFixed") return string(host::detail::toFixed(number, std::isnan(digits) ? 0.0 : digits));
        // ECMA-262 21.1.3.2: an undefined fractionDigits means as many digits
        // as the value needs, a form the typed path does not spell either.
        if (!given) host::throwRuntimeError("TypeError", "Number.prototype.toExponential without fractionDigits is not supported through a dynamic receiver");
        return string(host::detail::toExponential(number, std::isnan(digits) ? 0.0 : digits));
      }, gea::packEnvironment<std::string>(std::string(name)));
      result.emplace(name, Value::boxMethod<1>(callable));
    }
    return result;
  }();
  const auto found = methods.find(key.text());
  return found == methods.end() ? Value() : found->second;
}

/** `Boolean.prototype`'s two methods read off a boolean held as a dynamic value. */
inline Value dynamicBooleanPrototypeGet(const PropertyKey& key) {
  if (key.isSymbol()) return Value();
  using Args = gea::Ref<ArrayObject<Value>>;
  using Method = CallableObject<Value(Value, Args)>;
  static const std::map<std::string, Value> methods = [] {
    std::map<std::string, Value> result;
    for (const char* name : {"toString", "valueOf"}) {
      auto callable = Method(+[](void* environment, Value receiver, Args) -> Value {
        alignas(void*) unsigned char slot[sizeof(void*)];
        const std::string& method = *gea::unpackEnvironment<std::string>(environment, slot);
        if (receiver.tag() != Value::Tag::Boolean)
          host::throwRuntimeError("TypeError", "Boolean.prototype." + method + " requires that 'this' be a Boolean");
        const bool value = detail::unboxAs<bool>(receiver, Value::Tag::Boolean, "Boolean.prototype method receiver");
        if (method == "valueOf") return Value::box(Value::Tag::Boolean, value);
        return Value::box(Value::Tag::String, std::string(value ? "true" : "false"));
      }, gea::packEnvironment<std::string>(std::string(name)));
      result.emplace(name, Value::boxMethod<1>(callable));
    }
    return result;
  }();
  const auto found = methods.find(key.text());
  return found == methods.end() ? Value() : found->second;
}

// The intrinsic is one ordinary native array with its own method properties.
// Identity sidecars already carry descriptors on arrays; a new representation
// or a boxed array would lose that existing native ownership for no reason.
inline Ref<ArrayObject<Value>> arrayPrototypeObject() {
  static const Ref<ArrayObject<Value>> prototype = [] {
    auto object = makeRef<ArrayObject<Value>>();
    for (const char* name : dynamicArrayMethodNames) {
      const auto key = PropertyKey::string(name);
      auto descriptor = PropertyDescriptor::assignment(dynamicArrayPrototypeGet(key));
      descriptor.enumerable = false;
      nativeDynamicDefineProperty(object, key, descriptor);
    }
    return object;
  }();
  return prototype;
}

inline Value propertyKeyValue(const PropertyKey& key) {
  return key.isSymbol()
      ? Value::box(Value::Tag::Symbol, Symbol(static_cast<std::uint32_t>(key.symbolId())))
      : Value::box(Value::Tag::String, key.text());
}

inline Value proxyTrap(const DynamicProxy& state, const char* name) {
  Value trap = state.handler.getProperty(PropertyKey::string(name));
  if (trap.tag() == Value::Tag::Null) return Value();
  if (trap.tag() != Value::Tag::Undefined && trap.tag() != Value::Tag::Function)
    host::throwRuntimeError("TypeError", std::string("Proxy trap is not callable: ") + name);
  return trap;
}

inline PropertyDescriptor proxyDescriptorFrom(const Value& value) {
  if (!isObjectValue(value)) host::throwRuntimeError("TypeError", "A property descriptor must be an object");
  PropertyDescriptor result;
  const auto read = [&](const char* name, bool& present) {
    const auto key = PropertyKey::string(name);
    present = value.hasProperty(key);
    return present ? value.getProperty(key) : Value();
  };
  result.enumerable = host::detail::toBoolean(read("enumerable", result.hasEnumerable));
  result.configurable = host::detail::toBoolean(read("configurable", result.hasConfigurable));
  result.value = read("value", result.hasValue);
  result.writable = host::detail::toBoolean(read("writable", result.hasWritable));
  Value getter = read("get", result.hasGet);
  Value setter = read("set", result.hasSet);
  if (getter.tag() != Value::Tag::Undefined) {
    if (getter.tag() != Value::Tag::Function) host::throwRuntimeError("TypeError", "Descriptor getter must be callable");
    result.getIdentity = getter.identity();
    result.getterValue = getter;
    result.get = [getter](const Value& receiver) { return getter.callWithReceiver(receiver, {}); };
  }
  if (setter.tag() != Value::Tag::Undefined) {
    if (setter.tag() != Value::Tag::Function) host::throwRuntimeError("TypeError", "Descriptor setter must be callable");
    result.setIdentity = setter.identity();
    result.setterValue = setter;
    result.set = [setter](const Value& receiver, const Value& value) { setter.callWithReceiver(receiver, {value}); };
  }
  if (result.isAccessor() && result.isData()) host::throwRuntimeError("TypeError", "Descriptor mixes accessors and a data value");
  return result;
}

inline bool compatibleProxyDescriptor(bool extensible, const PropertyDescriptor& incoming, const PropertyDescriptor* current) {
  DynamicObject scratch;
  const auto key = PropertyKey::string("property");
  if (current) scratch.defineOwnProperty(key, *current);
  if (!extensible) scratch.preventExtensions();
  return scratch.defineOwnProperty(key, incoming);
}

inline bool dynamicProxyDescriptor(const Value& proxy, const PropertyKey& key, PropertyDescriptor& out) {
  const DynamicProxy state = proxy.proxyState();
  Value trap = proxyTrap(state, "getOwnPropertyDescriptor");
  if (trap.tag() == Value::Tag::Undefined) return state.target.ownDescriptor(key, out);
  const Value result = trap.callWithReceiver(state.handler, {state.target, propertyKeyValue(key)});
  PropertyDescriptor current;
  const bool exists = state.target.ownDescriptor(key, current);
  const bool extensible = state.target.isExtensible();
  if (result.tag() == Value::Tag::Undefined) {
    if (exists && (!current.configurable || !extensible)) host::throwRuntimeError("TypeError", "Proxy descriptor trap hid a protected property");
    return false;
  }
  DynamicObject complete;
  complete.defineOwnProperty(key, proxyDescriptorFrom(result));
  out = *complete.ownProperty(key);
  if (!compatibleProxyDescriptor(extensible, out, exists ? &current : nullptr) ||
      (!out.configurable && (!exists || current.configurable || (out.isData() && !out.writable && current.writable))))
    host::throwRuntimeError("TypeError", "Proxy descriptor trap violated a protected property");
  return true;
}

namespace runtime::iterator {
void installIteratorHelpers(Value& prototype);
}

namespace detail {
/** %GeneratorPrototype% and the storage iterators' prototypes (ECMA-262 27.5.1, 23.1.5.2) over one native cursor type in a box. */
template <typename E, typename TReturn, typename TNext>
struct BoxedIteratorProtocol {
  using Cursor = Iterator<E, TReturn, TNext>;
  using Args = gea::Ref<ArrayObject<Value>>;
  using Method = CallableObject<Value(Value, Args)>;
  using Completion = typename Cursor::ReturnStorage;
  static constexpr bool supported = DynamicCarrier<Cursor>::supported;

  static Cursor& cursorOf(const Value& receiver) {
    if (receiver.payloadType() != payloadTypeTagFor<Cursor>()) host::throwRuntimeError("TypeError", "next method called on incompatible receiver");
    return const_cast<Cursor&>(receiver.as<Cursor>());
  }
  static Value argument(const Args& arguments) { return arguments->size() == 0 ? Value() : arguments->readElement(0); }

  static Value step(Cursor& cursor, const E& entry) {
    Value value;
    if (!cursor.done()) value = DynamicCarrier<E>::out(entry);
    else if constexpr (!std::is_void_v<TReturn>)
      if (cursor.isGeneratorFrame()) value = DynamicCarrier<TReturn>::out(cursor.takeCompletionValue());
    Value result = Value::object();
    result.setProperty(PropertyKey::string("value"), std::move(value));
    result.setProperty(PropertyKey::string("done"), Value::box(Value::Tag::Boolean, cursor.done()));
    return result;
  }
  static Value next(void*, Value receiver, Args arguments) {
    Cursor& cursor = cursorOf(receiver);
    if constexpr (!std::is_void_v<TNext>) {
      if (cursor.isGeneratorFrame() && arguments->size() > 0) {
        if constexpr (DynamicCarrier<TNext>::supported) return step(cursor, cursor.resumeWith(DynamicCarrier<TNext>::in(argument(arguments), 0)));
        else host::throwRuntimeError("TypeError", "a dynamic next() sent a value this generator's yield cannot receive");
      }
    }
    return step(cursor, cursor.arrayNext());
  }
  static Value finish(void*, Value receiver, Args arguments) {
    Cursor& cursor = cursorOf(receiver);
    const Value sent = argument(arguments);
    if constexpr (std::is_void_v<TReturn>) {
      Value result = step(cursor, cursor.resumeReturn(Completion{}));
      if (cursor.done()) result.setProperty(PropertyKey::string("value"), sent);
      return result;
    } else {
      return step(cursor, cursor.resumeReturn(sent.tag() == Value::Tag::Undefined ? Completion{} : DynamicCarrier<TReturn>::in(sent, 0)));
    }
  }
  static Value raise(void*, Value receiver, Args arguments) {
    Cursor& cursor = cursorOf(receiver);
    return step(cursor, cursor.resumeThrow(std::make_exception_ptr(argument(arguments))));
  }

  static Value prototype(bool generator) {
    Value methods = Value::object();
    const auto install = [&](const PropertyKey& key, typename Method::Invoke entry) {
      PropertyDescriptor descriptor = PropertyDescriptor::assignment(Value::boxMethod<1>(Method(entry, nullptr)));
      descriptor.enumerable = false;
      methods.defineProperty(key, descriptor);
    };
    install(PropertyKey::string("next"), &next);
    runtime::iterator::installIteratorHelpers(methods);
    if (generator) {
      install(PropertyKey::string("return"), &finish);
      install(PropertyKey::string("throw"), &raise);
    }
    methods.freezeIntegrity();
    return methods;
  }
};

template <typename T>
struct BoxedIteratorProtocolOf;
template <typename E, typename TReturn, typename TNext>
struct BoxedIteratorProtocolOf<Iterator<E, TReturn, TNext>> : BoxedIteratorProtocol<E, TReturn, TNext> {};

template <typename T>
bool iteratorViewValue(const void* payload, Value& out) {
  using Protocol = BoxedIteratorProtocolOf<T>;
  if constexpr (Protocol::supported) {
    static const Value sequence = Protocol::prototype(false);
    static const Value generator = Protocol::prototype(true);
    out = static_cast<const T*>(payload)->isGeneratorFrame() ? generator : sequence;
    return true;
  } else return false;
}
}  // namespace detail

inline void Value::freezeIntegrity() const {
  Value viewed;
  if (nativeViewValue(viewed)) { viewed.freezeIntegrity(); return; }
  if (tag_ == Tag::Function) {
    functionProperties()->freezeIntegrity();
    return;
  }
  if (proxy_) host::throwRuntimeError("TypeError", "Object.freeze over a Proxy is not implemented");
  if (dynamic_) {
    asDynamicObject()->freezeIntegrity();
    return;
  }
  if (tag_ != Tag::Object) return;
  if (metadata_->fields != nullptr) metadata_->fields->freezeIndex(payload());
  if (metadata_->elements != nullptr) metadata_->elements->freeze(payload());
  detail::expandoFor(expandoAnchor(), true)->freezeIntegrity();
}

inline bool Value::hasFrozenIntegrity() const {
  Value viewed;
  if (nativeViewValue(viewed)) return viewed.hasFrozenIntegrity();
  if (tag_ == Tag::Function) return functionProperties()->hasFrozenIntegrity();
  if (proxy_) host::throwRuntimeError("TypeError", "Object.isFrozen over a Proxy is not implemented");
  if (dynamic_) return asDynamicObject()->hasFrozenIntegrity();
  // Primitives have no own properties and cannot be extended, so the
  // integrity predicate is vacuously true (ECMA-262 TestIntegrityLevel).
  if (tag_ != Tag::Object) return true;
  const auto expando = detail::expandoFor(expandoAnchor(), false);
  if (!expando || !expando->hasFrozenIntegrity()) return false;
  return metadata_->elements == nullptr || metadata_->elements->frozen(payload());
}

inline bool Value::isExtensible() const {
  Value viewed;
  if (nativeViewValue(viewed)) return viewed.isExtensible();
  if (tag_ == Tag::Function) return functionProperties()->extensible();
  if (proxy_) {
    const DynamicProxy state = proxyState();
    Value trap = proxyTrap(state, "isExtensible");
    if (trap.tag() == Tag::Undefined) return state.target.isExtensible();
    const bool result = host::detail::toBoolean(trap.callWithReceiver(state.handler, {state.target}));
    if (result != state.target.isExtensible()) host::throwRuntimeError("TypeError", "Proxy isExtensible trap disagrees with its target");
    return result;
  }
  if (dynamic_) return asDynamicObject()->extensible();
  if (metadata_->fields != nullptr && !metadata_->fields->extensible(payload())) return false;
  if (metadata_->elements != nullptr && metadata_->elements->frozen(payload())) return false;
  const auto expando = detail::expandoFor(expandoAnchor(), false);
  return !expando || expando->extensible();
}

inline std::vector<PropertyKey> Value::ownPropertyKeys() const {
  Value viewed;
  if (nativeViewValue(viewed)) return viewed.ownPropertyKeys();
  if (proxy_) {
    const DynamicProxy state = proxyState();
    Value trap = proxyTrap(state, "ownKeys");
    if (trap.tag() == Tag::Undefined) return state.target.ownPropertyKeys();
    Value result = trap.callWithReceiver(state.handler, {state.target});
    if (!isObjectValue(result)) host::throwRuntimeError("TypeError", "Proxy ownKeys trap must return an object");
    const double rawLength = dynamicToNumber(result.getProperty(PropertyKey::string("length")));
    const std::size_t length = rawLength > 0 ? static_cast<std::size_t>(std::min(std::floor(rawLength), 9007199254740991.0)) : 0;
    std::vector<PropertyKey> keys;
    for (std::size_t i = 0; i < length; ++i) {
      const Value item = result.getProperty(PropertyKey::string(std::to_string(i)));
      if (item.tag() != Tag::String && item.tag() != Tag::Symbol) host::throwRuntimeError("TypeError", "Proxy ownKeys item must be string or symbol");
      const auto key = host::toPropertyKey(item);
      if (std::find(keys.begin(), keys.end(), key) != keys.end()) host::throwRuntimeError("TypeError", "Proxy ownKeys returned duplicate keys");
      keys.push_back(key);
    }
    const bool extensible = state.target.isExtensible();
    const auto targetKeys = state.target.ownPropertyKeys();
    for (const auto& key : targetKeys) {
      PropertyDescriptor descriptor;
      state.target.ownDescriptor(key, descriptor);
      if ((!extensible || !descriptor.configurable) && std::find(keys.begin(), keys.end(), key) == keys.end())
        host::throwRuntimeError("TypeError", "Proxy ownKeys hid a protected key");
    }
    if (!extensible && keys.size() != targetKeys.size()) host::throwRuntimeError("TypeError", "Proxy ownKeys added keys to a non-extensible target");
    return keys;
  }
  if (dynamic_) return asDynamicObject()->ownKeys();
  if (tag_ == Tag::Function) return functionProperties()->ownKeys();
  std::vector<PropertyKey> keys;
  if (tag_ == Tag::String) {
    const std::size_t length = runtime::string::utf16Length(as<std::string>());
    keys.reserve(length + 1);
    for (std::size_t index = 0; index < length; ++index) keys.push_back(PropertyKey::string(std::to_string(index)));
    keys.push_back(PropertyKey::string("length"));
    return keys;
  }
  // `Dictionary<Value>` has no `metadata_->fields`, so without this arm a boxed
  // table reported no keys at all: `Object.keys` of a record read back out of a
  // `Map<string, unknown>` came out empty while `ownDescriptor` still answered
  // for every entry.
  if (metadata_->payloadType == detail::payloadTypeTagFor<gea::Ref<gea::Dictionary<gea::Value>>>()) {
    if (const gea::Value* gea_viewed = gea::dictionary::viewedObjectOf(*this)) return gea_viewed->ownPropertyKeys();
    const gea::Ref<gea::Dictionary<gea::Value>>& dictionary = as<gea::Ref<gea::Dictionary<gea::Value>>>();
    if (dictionary) for (const auto& key : dictionary->enumerableKeys()) keys.push_back(PropertyKey::string(key));
    return detail::ordinaryOwnPropertyKeyOrder(std::move(keys));
  }
  if (metadata_->fields) metadata_->fields->ownKeys(payload(), keys);
  if (metadata_->elements) {
    for (std::size_t i = 0; i < metadata_->elements->length(payload()); ++i) {
      if (metadata_->elements->has != nullptr) {
        if (metadata_->elements->has(payload(), i)) keys.push_back(PropertyKey::string(std::to_string(i)));
      } else {
        Value ignored;
        if (metadata_->elements->element(payload(), i, ignored)) keys.push_back(PropertyKey::string(std::to_string(i)));
      }
    }
    keys.push_back(PropertyKey::string("length"));
  }
  const gea::Ref<void> anchor = expandoAnchor();
  const auto expando = detail::expandoFor(anchor, false);
  if (expando) for (const auto& key : expando->ownKeys()) keys.push_back(key);
  return detail::nativeOwnKeysInCreationOrder(anchor.get(), std::move(keys));
}

inline bool Value::defineProperty(const PropertyKey& key, const PropertyDescriptor& descriptor) const {
  Value viewed;
  if (nativeViewValue(viewed)) return viewed.defineProperty(key, descriptor);
  if (proxy_) {
    const DynamicProxy state = proxyState();
    Value trap = proxyTrap(state, "defineProperty");
    if (trap.tag() == Tag::Undefined) return state.target.defineProperty(key, descriptor);
    Value object = Value::object();
    if (descriptor.hasValue) object.setProperty(PropertyKey::string("value"), descriptor.value);
    if (descriptor.hasWritable) object.setProperty(PropertyKey::string("writable"), Value::box(Tag::Boolean, descriptor.writable));
    if (descriptor.hasEnumerable) object.setProperty(PropertyKey::string("enumerable"), Value::box(Tag::Boolean, descriptor.enumerable));
    if (descriptor.hasConfigurable) object.setProperty(PropertyKey::string("configurable"), Value::box(Tag::Boolean, descriptor.configurable));
    if (descriptor.hasGet) {
      Value getter = descriptor.getterValue;
      if (getter.tag() == Tag::Undefined && descriptor.get) {
        using Get = PropertyDescriptor::Getter;
        getter = Value::boxMethod(CallableObject<Value(Value)>(+[](void* env, Value receiver) -> Value {
          alignas(void*) unsigned char slot[sizeof(void*)];
          return (*gea::unpackEnvironment<Get>(env, slot))(receiver);
        }, gea::packEnvironment<Get>(descriptor.get)));
      }
      object.setProperty(PropertyKey::string("get"), getter);
    }
    if (descriptor.hasSet) {
      Value setter = descriptor.setterValue;
      if (setter.tag() == Tag::Undefined && descriptor.set) {
        using Set = PropertyDescriptor::Setter;
        setter = Value::boxMethod(CallableObject<void(Value, Value)>(+[](void* env, Value receiver, Value value) {
          alignas(void*) unsigned char slot[sizeof(void*)];
          (*gea::unpackEnvironment<Set>(env, slot))(receiver, value);
        }, gea::packEnvironment<Set>(descriptor.set)));
      }
      object.setProperty(PropertyKey::string("set"), setter);
    }
    if (!host::detail::toBoolean(trap.callWithReceiver(state.handler, {state.target, propertyKeyValue(key), object}))) return false;
    PropertyDescriptor current;
    const bool exists = state.target.ownDescriptor(key, current);
    if (!compatibleProxyDescriptor(state.target.isExtensible(), descriptor, exists ? &current : nullptr) ||
        (descriptor.hasConfigurable && !descriptor.configurable && (!exists || current.configurable)) ||
        (exists && !current.configurable && current.isData() && current.writable && descriptor.hasWritable && !descriptor.writable))
      host::throwRuntimeError("TypeError", "Proxy defineProperty trap violated a protected property");
    return true;
  }
  if (dynamic_) return asDynamicObject()->defineOwnProperty(key, descriptor);
  // `Dictionary<Value>` has its own arm in `getProperty`/`setProperty`/
  // `hasProperty`/`deleteProperty` (see the comment above `nativeFieldOpsFor`'s
  // `TypedStringDictionaryTable` branch) because it is an index-signature
  // store with no fixed field table -- `metadata_->fields` is null for it, so
  // without this arm `defineProperty` fell all the way to the expando sidecar
  // below. That sidecar is keyed on the box's identity, not the dictionary's
  // own entries, so `Reflect.set`/`Object.defineProperty` (both of which route
  // through here) silently wrote a key nothing else ever reads: a direct
  // `dictionary->read(key)` afterwards still saw the old table, unmodified.
  if (metadata_->payloadType == detail::payloadTypeTagFor<gea::Ref<gea::Dictionary<gea::Value>>>()) {
    if (const gea::Value* gea_viewed = gea::dictionary::viewedObjectOf(*this)) return gea_viewed->defineProperty(key, descriptor);
    const gea::Ref<gea::Dictionary<gea::Value>>& dictionary = as<gea::Ref<gea::Dictionary<gea::Value>>>();
    return dictionary && detail::nativeDocumentDefine(dictionary, key, descriptor);
  }
  if (tag_ == Tag::Function) return functionProperties()->defineOwnProperty(key, descriptor);
  // The fixed half first, exactly as `nativeDynamicDefineProperty` orders it:
  // a payload that models its own attributes answers for its own keys before
  // an index sidecar or the descriptor comparison below is consulted. Only a
  // payload that states the whole own-field protocol installs this hook, so
  // for every other native the next two branches are unchanged.
  if (metadata_->fields != nullptr && metadata_->fields->matchesField != nullptr &&
      metadata_->fields->matchesField(payload(), key)) {
    return metadata_->fields->defineField(payload(), key, descriptor, isExtensible());
  }
  if (metadata_->fields != nullptr && metadata_->fields->matchesIndex(payload(), key)) {
    return metadata_->fields->defineIndex(payload(), key, descriptor, isExtensible());
  }
  if (metadata_->elements && metadata_->elements->define != nullptr) {
    std::size_t index;
    if (detail::arrayIndexOfKey(key, index)) return metadata_->elements->define(payload(), index, descriptor);
    if (!key.isSymbol() && key.text() == "length" && metadata_->elements->defineLength != nullptr)
      return metadata_->elements->defineLength(payload(), descriptor);
  }
  PropertyDescriptor current;
  if (ownDescriptor(key, current)) {
    if (!compatibleProxyDescriptor(isExtensible(), descriptor, &current)) return false;
    // Native fields retain their native storage. Attribute changes require a
    // native integrity/descriptor sidecar; never pretend to install one.
    if (descriptor.isAccessor() || (descriptor.hasWritable && descriptor.writable != current.writable) ||
        (descriptor.hasEnumerable && descriptor.enumerable != current.enumerable) ||
        (descriptor.hasConfigurable && descriptor.configurable != current.configurable)) return false;
    if (descriptor.hasValue) { Value self = *this; self.setProperty(key, descriptor.value); }
    return true;
  }
  if (metadata_->elements) {
    std::size_t index = 0;
    if (detail::arrayIndexOfKey(key, index)) {
      if (!descriptor.hasValue || !descriptor.hasWritable || !descriptor.writable || !descriptor.hasEnumerable ||
          !descriptor.enumerable || !descriptor.hasConfigurable || !descriptor.configurable) return false;
      return metadata_->elements->setElement(payload(), index, descriptor.value);
    }
  }
  const gea::Ref<void> anchor = expandoAnchor();
  if (!detail::expandoFor(anchor, true)->defineOwnProperty(key, descriptor)) return false;
  if (metadata_->fields)
    detail::noteNativeOwnKeyCreated(anchor, key, [&](std::vector<PropertyKey>& keys) { metadata_->fields->ownKeys(payload(), keys); });
  return true;
}

inline bool Value::ownDescriptor(const PropertyKey& key, PropertyDescriptor& out) const {
  Value viewed;
  if (nativeViewValue(viewed)) return viewed.ownDescriptor(key, out);
  if (proxy_) return dynamicProxyDescriptor(*this, key, out);
  if (tag_ == Tag::Function) {
    const auto* descriptor = functionProperties()->ownProperty(key);
    if (!descriptor) return false;
    out = *descriptor; return true;
  }
  if (dynamic_) {
    const auto* descriptor = asDynamicObject()->ownProperty(key);
    if (!descriptor) return false;
    out = *descriptor;
    return true;
  }
  // See the matching arm in `defineProperty`: `Dictionary<Value>` answers for
  // its own keys directly rather than through `metadata_->fields`, and
  // `ownDescriptor` needs the same arm `getProperty`/`hasProperty` already
  // have or `Reflect.set`'s existence check (and `for`-`in`/`Object.keys`,
  // which filter through `ownDescriptor`) never see what the table holds.
  if (metadata_->payloadType == detail::payloadTypeTagFor<gea::Ref<gea::Dictionary<gea::Value>>>()) {
    if (const gea::Value* gea_viewed = gea::dictionary::viewedObjectOf(*this)) return gea_viewed->ownDescriptor(key, out);
    const gea::Ref<gea::Dictionary<gea::Value>>& dictionary = as<gea::Ref<gea::Dictionary<gea::Value>>>();
    return dictionary && detail::nativeDocumentDescriptor(dictionary, key, out);
  }
  if (tag_ == Tag::String && detail::stringOwnDescriptor(as<std::string>(), key, out)) return true;
  if (metadata_->fields) {
    if (metadata_->fields->ownDescriptor(payload(), key, out)) {
      const auto integrity = detail::expandoFor(expandoAnchor(), false);
      if (integrity && integrity->nativeFieldsFrozen()) out.writable = false;
      return true;
    }
    if (metadata_->fields->ownIndexDescriptor(payload(), key, out)) return true;
    if (metadata_->fields->matchesIndex(payload(), key)) return false;
  }
  if (metadata_->elements) {
    const auto integrity = detail::expandoFor(expandoAnchor(), false);
    const bool frozen = integrity && integrity->hasFrozenIntegrity();
    if (!key.isSymbol() && key.text() == "length") {
      out = PropertyDescriptor::assignment(Value::box(Tag::Number, static_cast<double>(metadata_->elements->length(payload()))));
      out.enumerable = out.configurable = false;
      out.writable = !frozen && (metadata_->elements->writableLength == nullptr || metadata_->elements->writableLength(payload()));
      return true;
    }
    std::size_t index = 0;
    if (detail::arrayIndexOfKey(key, index) && metadata_->elements->ownDescriptor != nullptr)
      return metadata_->elements->ownDescriptor(payload(), index, out);
    Value found;
    if (detail::arrayIndexOfKey(key, index) && metadata_->elements->element(payload(), index, found)) {
      out = PropertyDescriptor::assignment(found);
      if (frozen) out.writable = out.configurable = false;
      return true;
    }
  }
  const auto expando = detail::expandoFor(expandoAnchor(), false);
  const auto* descriptor = expando ? expando->ownProperty(key) : nullptr;
  if (!descriptor) return false;
  out = *descriptor;
  return true;
}

template <typename Receiver>
inline Value dynamicProxyCallEntry(const Value& proxy, const Receiver& receiver, const std::vector<Value>& arguments) {
  const DynamicProxy state = proxy.proxyState();
  Value trap = proxyTrap(state, "apply");
  if (trap.tag() == Value::Tag::Undefined) return state.target.callWithReceiver(receiver, arguments);
  auto array = gea::makeRef<ArrayObject<Value>>();
  for (const Value& argument : arguments) array->push(argument);
  const Value logical = [&]() -> Value {
    if constexpr (std::is_same_v<Receiver, NativeCallReceiver>) return receiver.dynamicValue();
    else return receiver;
  }();
  return trap.callWithReceiver(state.handler, {state.target, logical, Value::box(Value::Tag::Object, array)});
}

inline Value dynamicProxyCall(const Value& proxy, const Value& receiver, const std::vector<Value>& arguments) {
  return dynamicProxyCallEntry(proxy, receiver, arguments);
}
inline Value dynamicProxyCall(const Value& proxy, const NativeCallReceiver& receiver, const std::vector<Value>& arguments) {
  return dynamicProxyCallEntry(proxy, receiver, arguments);
}

inline Value dynamicProxyGet(const Value& proxy, const PropertyKey& key, const Value& receiver) {
  // Copy the references: a trap may revoke this proxy while it is running.
  const DynamicProxy state = proxy.proxyState();
  Value trap = proxyTrap(state, "get");
  if (trap.tag() == Value::Tag::Undefined) return state.target.getProperty(key, receiver);
  Value result = trap.callWithReceiver(state.handler, {state.target, propertyKeyValue(key), receiver});
  PropertyDescriptor descriptor;
  if (state.target.ownDescriptor(key, descriptor) && !descriptor.configurable) {
    if (descriptor.isAccessor() ? !descriptor.get && result.tag() != Value::Tag::Undefined
                                : !descriptor.writable && !Value::sameValue(result, descriptor.value))
      host::throwRuntimeError("TypeError", "Proxy get trap violated a non-configurable property");
  }
  return result;
}

inline bool dynamicProxySet(const Value& proxy, const PropertyKey& key, const Value& value, const Value& receiver) {
  DynamicProxy state = proxy.proxyState();
  Value trap = proxyTrap(state, "set");
  if (trap.tag() == Value::Tag::Undefined) return state.target.reflectSet(key, value, receiver);
  if (!host::detail::toBoolean(trap.callWithReceiver(state.handler, {state.target, propertyKeyValue(key), value, receiver}))) return false;
  PropertyDescriptor descriptor;
  if (state.target.ownDescriptor(key, descriptor) && !descriptor.configurable) {
    if (descriptor.isAccessor() ? !descriptor.set : !descriptor.writable && !Value::sameValue(value, descriptor.value))
      host::throwRuntimeError("TypeError", "Proxy set trap violated a non-configurable property");
  }
  return true;
}

inline bool dynamicProxyHas(const Value& proxy, const PropertyKey& key) {
  const DynamicProxy state = proxy.proxyState();
  Value trap = proxyTrap(state, "has");
  if (trap.tag() == Value::Tag::Undefined) return state.target.hasProperty(key);
  const bool result = host::detail::toBoolean(trap.callWithReceiver(state.handler, {state.target, propertyKeyValue(key)}));
  PropertyDescriptor descriptor;
  const auto object = state.target.asDynamicObject();
  if (!result && state.target.ownDescriptor(key, descriptor) && (!descriptor.configurable || (object && !object->extensible())))
    host::throwRuntimeError("TypeError", "Proxy has trap hid a protected property");
  return result;
}

inline bool dynamicProxyDelete(const Value& proxy, const PropertyKey& key) {
  DynamicProxy state = proxy.proxyState();
  Value trap = proxyTrap(state, "deleteProperty");
  if (trap.tag() == Value::Tag::Undefined) return state.target.deleteProperty(key);
  const bool result = host::detail::toBoolean(trap.callWithReceiver(state.handler, {state.target, propertyKeyValue(key)}));
  PropertyDescriptor descriptor;
  const auto object = state.target.asDynamicObject();
  if (result && state.target.ownDescriptor(key, descriptor) && (!descriptor.configurable || (object && !object->extensible())))
    host::throwRuntimeError("TypeError", "Proxy deleteProperty trap hid a protected property");
  return result;
}

inline bool Value::reflectSet(const PropertyKey& key, const Value& value, const Value& receiver) {
  Value viewed;
  if (nativeViewValue(viewed)) return viewed.reflectSet(key, value, receiver);
  if (!isObjectValue(*this)) host::throwRuntimeError("TypeError", "Reflect.set target must be an object");
  if (proxy_) return dynamicProxySet(*this, key, value, receiver);
  PropertyDescriptor descriptor;
  const bool exists = ownDescriptor(key, descriptor);
  if (!exists && dynamic_ && asDynamicObject()->prototype()) {
    Value parent;
    parent.tag_ = Tag::Object;
    parent.dynamic_ = true;
    parent.held_ = asDynamicObject()->prototype();
    return parent.reflectSet(key, value, receiver);
  }
  if (!exists && metadata_->prototype != nullptr) {
    const auto result = metadata_->prototype->set(payload(), key, value, receiver);
    if (result != detail::NativePrototypeOps::SetResult::Absent) {
      return result == detail::NativePrototypeOps::SetResult::Accepted;
    }
  }
  if (exists) {
    if (descriptor.isAccessor()) {
      // A native setter runs through its own published dynamic frame.
      if (descriptor.hasSet && descriptor.nativeSet) {
        descriptor.nativeSet.observeWrite(NativeCallReceiver::fromValue(receiver), value);
        return true;
      }
      if (!descriptor.set) return false;
      descriptor.set(receiver, value);
      return true;
    }
    if (!descriptor.writable) return false;
  }
  if (!isObjectValue(receiver)) return false;
  PropertyDescriptor existing;
  if (receiver.ownDescriptor(key, existing)) {
    if (existing.isAccessor() || !existing.writable) return false;
    PropertyDescriptor update;
    update.hasValue = true;
    update.value = value;
    return receiver.defineProperty(key, update);
  }
  return receiver.defineProperty(key, PropertyDescriptor::assignment(value));
}

template <typename T>
inline Value reflectBox(const T& value) { return detail::DynamicCarrier<std::decay_t<T>>::out(value); }

template <typename T, typename K, typename R>
inline Value reflectGet(const T& target, const K& key, const R& receiver) {
  const Value object = reflectBox(target);
  if (!isObjectValue(object)) host::throwRuntimeError("TypeError", "Reflect.get target must be an object");
  return object.getProperty(host::toPropertyKey(reflectBox(key)), reflectBox(receiver));
}
template <typename T, typename K>
inline Value reflectGet(const T& target, const K& key) { return reflectGet(target, key, target); }

template <typename T, typename K, typename V, typename R>
inline bool reflectSet(const T& target, const K& key, const V& value, const R& receiver) {
  Value object = reflectBox(target);
  return object.reflectSet(host::toPropertyKey(reflectBox(key)), reflectBox(value), reflectBox(receiver));
}
template <typename T, typename K, typename V>
inline bool reflectSet(const T& target, const K& key, const V& value) { return reflectSet(target, key, value, target); }

template <typename T, typename K>
inline bool reflectHas(const T& target, const K& key) {
  const Value object = reflectBox(target);
  if (!isObjectValue(object)) host::throwRuntimeError("TypeError", "Reflect.has target must be an object");
  return object.hasProperty(host::toPropertyKey(reflectBox(key)));
}
/**
 * `Reflect.getOwnPropertyDescriptor` -- the own descriptor as a fresh object,
 * or `undefined` when the property is absent.
 *
 * `Value::ownDescriptor` already routes a Proxy through its own
 * `getOwnPropertyDescriptor` trap and enforces the invariants
 * (`dynamicProxyDescriptor`), so this is only the crossing back: the internal
 * `PropertyDescriptor` rendered as the ordinary JavaScript object the language
 * hands the program, with the same field set `Value::defineProperty` writes
 * when it crosses the other way.
 */
template <typename T, typename K>
inline Value reflectOwnDescriptor(const T& target, const K& key) {
  const Value object = reflectBox(target);
  if (!isObjectValue(object)) host::throwRuntimeError("TypeError", "Reflect.getOwnPropertyDescriptor target must be an object");
  PropertyDescriptor descriptor;
  if (!object.ownDescriptor(host::toPropertyKey(reflectBox(key)), descriptor)) return Value();
  Value result = Value::object();
  if (descriptor.isAccessor()) {
    result.setProperty(PropertyKey::string("get"), descriptor.getterValue);
    result.setProperty(PropertyKey::string("set"), descriptor.setterValue);
  } else {
    result.setProperty(PropertyKey::string("value"), descriptor.value);
    result.setProperty(PropertyKey::string("writable"), Value::box(Value::Tag::Boolean, descriptor.writable));
  }
  result.setProperty(PropertyKey::string("enumerable"), Value::box(Value::Tag::Boolean, descriptor.enumerable));
  result.setProperty(PropertyKey::string("configurable"), Value::box(Value::Tag::Boolean, descriptor.configurable));
  return result;
}

template <typename T, typename K>
inline bool reflectDelete(const T& target, const K& key) {
  Value object = reflectBox(target);
  if (!isObjectValue(object)) host::throwRuntimeError("TypeError", "Reflect.deleteProperty target must be an object");
  return object.deleteProperty(host::toPropertyKey(reflectBox(key)));
}

template <typename T, typename A>
inline Value reflectConstruct(const T& target, const A& argumentsList) {
  Value ctor = reflectBox(target);
  Value list = reflectBox(argumentsList);
  if (!isObjectValue(list)) host::throwRuntimeError("TypeError", "Reflect.construct argumentsList must be an object");
  std::vector<Value> args;
  Value lengthVal = list.getProperty(PropertyKey::string("length"));
  std::size_t length = 0;
  if (lengthVal.tag() == Value::Tag::Number) {
    double n = lengthVal.as<double>();
    if (n > 0) length = static_cast<std::size_t>(n);
  }
  args.reserve(length);
  for (std::size_t i = 0; i < length; ++i) args.push_back(list.getProperty(PropertyKey::string(std::to_string(i))));
  return ctor.construct(args);
}

template <typename T, typename A, typename N>
inline Value reflectConstruct(const T& target, const A& argumentsList, const N&) {
  return reflectConstruct(target, argumentsList);
}

inline std::string objectTagText(const char* tag) {
  // One sized construction instead of `"[object " + tag + "]"`, which builds a
  // temporary from the prefix and then appends twice (three strlen/copies).
  constexpr std::size_t prefix = 8;
  const std::size_t length = std::char_traits<char>::length(tag);
  std::string text(prefix + length + 1, ']');
  std::memcpy(text.data(), "[object ", prefix);
  std::memcpy(text.data() + prefix, tag, length);
  return text;
}

inline std::string objectTagWithOverride(const Value& tag, const char* builtinTag) {
  return tag.tag() == Value::Tag::String ? std::string("[object ") + tag.as<std::string>() + "]" : objectTagText(builtinTag);
}

template <typename T>
std::string objectTag(const Ref<T>& object, const char* builtinTag, const char* defaultTag = nullptr) {
  if (!object) return objectTagText("Null");
  Value tag;
  const auto key = PropertyKey::symbol(wellKnownSymbol(detail::WellKnownSymbol::ToStringTag));
  if (nativeDynamicRead(object, key, tag)) return objectTagWithOverride(tag, builtinTag);
  return objectTagText(defaultTag ? defaultTag : builtinTag);
}

template <typename Callable>
std::string callableObjectTag(const Callable& callable, const char* builtinTag, const char* defaultTag) {
  const auto& identity = callable.functionObjectIdentity();
  const auto key = PropertyKey::symbol(wellKnownSymbol(detail::WellKnownSymbol::ToStringTag));
  if (identity && identity->properties) {
    // The native callable only crosses a dynamic boundary if a program-supplied
    // accessor actually needs its `this`. Absent and data properties never box it.
    Value tag;
    if (identity->properties->readWithReceiver(key, [&] { return Value::box(Value::Tag::Function, callable); }, tag))
      return objectTagWithOverride(tag, builtinTag);
  }
  return objectTagText(defaultTag ? defaultTag : builtinTag);
}

template <typename Result, typename... Arguments>
std::string objectTag(const CallableObject<Result(Arguments...)>& callable, const char* builtinTag, const char* defaultTag = nullptr) {
  return callableObjectTag(callable, builtinTag, defaultTag);
}

template <typename Result, typename... Arguments, typename Constructed, typename... ConstructArguments>
std::string objectTag(const CallableConstructorObject<Result(Arguments...), Constructed(ConstructArguments...)>& callable,
                      const char* builtinTag, const char* defaultTag = nullptr) {
  return callableObjectTag(callable, builtinTag, defaultTag);
}

template <typename T>
requires (std::is_arithmetic_v<T> || std::is_same_v<T, std::string> || std::is_same_v<T, Symbol> ||
          std::is_same_v<T, BigInt> || std::is_same_v<T, Undefined> || std::is_same_v<T, std::nullptr_t>)
std::string objectTag(const T&, const char* builtinTag, const char* defaultTag = nullptr) {
  return objectTagText(defaultTag ? defaultTag : builtinTag);
}

inline std::string hostIntrinsicObjectTag(const char* protocol, const char* builtinTag, const char* defaultTag = nullptr) {
  const auto key = PropertyKey::symbol(wellKnownSymbol(detail::WellKnownSymbol::ToStringTag));
  // Non-const binding on purpose: `hostIntrinsicSidecar` hands back a reference into
  // its own function-local static map, never into the argument, but gcc's
  // -Wdangling-reference heuristic fires on a CONST reference bound to a call whose
  // argument is a temporary (the std::string built from `protocol`), and ESP-IDF
  // builds with -Werror. Every emitter-generated sidecar site already spells `auto&`.
  auto& properties = detail::hostIntrinsicSidecar(protocol);
  if (properties.hasOverride(key)) return objectTagWithOverride(properties.get(key), builtinTag);
  return objectTagText(properties.isRemoved(key) || !defaultTag ? builtinTag : defaultTag);
}

inline std::string objectTag(const char*, const char* builtinTag, const char* defaultTag = nullptr) {
  return objectTagText(defaultTag ? defaultTag : builtinTag);
}

inline std::string dynamicIntrinsicObjectTag(const Value& value, const char* builtinTag, const char* defaultTag) {
  PropertyDescriptor descriptor;
  if (!value.ownDescriptor(PropertyKey::symbol(wellKnownSymbol(detail::WellKnownSymbol::ToStringTag)), descriptor))
    return objectTagText(defaultTag);
  const Value tag = descriptor.isAccessor() ? (descriptor.get ? descriptor.get(value) : Value()) : descriptor.value;
  return objectTagWithOverride(tag, builtinTag);
}

inline std::string objectTag(const Value& value, const char* = "Object", const char* = nullptr) {
  // A plain open document (a `Dictionary<Value>` that views nothing) is no Array, Date, RegExp, Error, Map or
  // ArrayBuffer, and its symbol-keyed read is always `undefined` (`getProperty` stores no symbols in it), so its tag is "Object".
  // A serializer's isDate/isRegExp brand checks may ask this of every nested document it visits.
  if (value.tag() == Value::Tag::Object && !value.isProxy() && !value.isDynamicObject() &&
      value.payloadType() == detail::payloadTypeTagFor<gea::Ref<gea::Dictionary<Value>>>() && gea::dictionary::viewedObjectOf(value) == nullptr)
    return objectTagText("Object");
  const char* builtinTag = "Object";
  switch (value.tag()) {
    case Value::Tag::Undefined: return objectTagText("Undefined");
    case Value::Tag::Null: return objectTagText("Null");
    case Value::Tag::Boolean: return objectTagText("Boolean");
    case Value::Tag::Number: return objectTagText("Number");
    case Value::Tag::String: return objectTagText("String");
    case Value::Tag::Symbol: return objectTagText("Symbol");
    case Value::Tag::BigInt: return objectTagText("BigInt");
    case Value::Tag::Function: builtinTag = "Function"; break;
    case Value::Tag::Object: break;
  }
  // IsArray also validates a proxy before the single observable @@toStringTag
  // read. A proxy around Date does not inherit its target's [[DateValue]] slot.
  if (value.isArrayPayload()) builtinTag = "Array";
  else if (!value.isProxy()) {
    if (host::instanceOfDate(value)) builtinTag = "Date";
    else if (host::instanceOfRegExp(value)) builtinTag = "RegExp";
    else if (host::isRuntimeError(value)) builtinTag = "Error";
    else if (value.isMapPayload()) return dynamicIntrinsicObjectTag(value, "Object", "Map");
    else if (host::instanceOfArrayBuffer(value)) return dynamicIntrinsicObjectTag(value, "Object", "ArrayBuffer");
  }
  // The @@toStringTag read of a native record or class instance is a remembered miss like any literal-keyed read.
  static const PropertyKey toStringTagKey = PropertyKey::symbol(wellKnownSymbol(detail::WellKnownSymbol::ToStringTag));
  static detail::LiteralReadCache toStringTagCache;
  return objectTagWithOverride(value.getLiteralProperty(toStringTagKey, toStringTagCache), builtinTag);
}

inline std::string objectTag(const FunctionValue& value, const char* builtinTag = "Function", const char* defaultTag = nullptr) {
  return objectTag(static_cast<const Value&>(value), builtinTag, defaultTag);
}

}  // namespace gea
