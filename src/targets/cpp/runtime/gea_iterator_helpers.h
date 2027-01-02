#ifndef GEA_ITERATOR_HELPERS_H
#define GEA_ITERATOR_HELPERS_H

#include <cmath>
#include <limits>
#include <string>

namespace gea::runtime::iterator {

using MethodArguments = gea::Ref<gea::ArrayObject<gea::Value>>;
using NativeMethod = gea::CallableObject<gea::Value(gea::Value, MethodArguments)>;

inline void installMethod(gea::Value& prototype, const gea::PropertyKey& key, typename NativeMethod::Invoke entry) {
  gea::PropertyDescriptor descriptor = gea::PropertyDescriptor::assignment(gea::Value::boxMethod<1>(NativeMethod(entry, nullptr)));
  descriptor.enumerable = false;
  prototype.defineProperty(key, descriptor);
}

inline gea::PropertyKey iteratorKey() {
  return gea::PropertyKey::symbol(gea::wellKnownSymbol(gea::detail::WellKnownSymbol::Iterator));
}

inline gea::Value receiverItself(void*, gea::Value receiver, MethodArguments) { return receiver; }

inline gea::Value iterationResult(gea::Value value, bool done) {
  gea::Value result = gea::Value::object();
  result.setProperty(gea::PropertyKey::string("value"), std::move(value));
  result.setProperty(gea::PropertyKey::string("done"), gea::Value::box(gea::Value::Tag::Boolean, done));
  return result;
}

inline gea::Ref<gea::ArrayObject<gea::Value>> gather(const gea::Value& source) {
  if (source.tag() == gea::Value::Tag::Undefined || source.tag() == gea::Value::Tag::Null)
    gea::host::throwRuntimeError("TypeError", gea::host::detail::toString(source) + " is not iterable");
  auto values = gea::makeRef<gea::ArrayObject<gea::Value>>();
  if (gea::host::instanceOfSet(source)) {
    const auto members = gea::detail::unboxDynamicSet(source, "Array.from");
    for (const auto& member : members->items()) values->push(gea::Value(member));
    return values;
  }
  if (gea::host::instanceOfMap(source)) {
    const auto pairs = gea::detail::unboxDynamicMap(source, "Array.from");
    for (const auto& entry : pairs->entries()) {
      auto pair = gea::makeRef<gea::ArrayObject<gea::Value>>();
      pair->push(gea::Value(entry.first));
      pair->push(gea::Value(entry.second));
      values->push(gea::Value::box(gea::Value::Tag::Object, pair));
    }
    return values;
  }
  const gea::Value method = source.getProperty(iteratorKey());
  if (method.tag() == gea::Value::Tag::Function || source.isArrayPayload() || source.tag() == gea::Value::Tag::String) {
    appendGather(*values, getIterator(source));
    return values;
  }
  const double length = gea::dynamicToNumber(source.getProperty(gea::PropertyKey::string("length")));
  for (double index = 0; index < length; ++index) values->push(source.getProperty(gea::PropertyKey::number(index)));
  return values;
}

struct DirectIterator {
  gea::Value object;
  gea::Value next;

  static DirectIterator of(const gea::Value& object) {
    if (!isObject(object)) gea::host::throwRuntimeError("TypeError", "Iterator helper called on non-object");
    return {object, object.getProperty(gea::PropertyKey::string("next"))};
  }
  Step advance() const {
    const gea::Value result = next.callWithReceiver(object, {});
    if (!isObject(result)) throwNotIterable("iterator next method returned a non-object value");
    if (gea::host::detail::toBoolean(result.getProperty(gea::PropertyKey::string("done")))) return Step{gea::Value(), true};
    return Step{result.getProperty(gea::PropertyKey::string("value")), false};
  }
  template <typename Body>
  auto closingOnThrow(Body body) const {
    GEA_EH_TRY_ANY(gea_eh_failed) {
      return body();
    } GEA_EH_CATCH_ANY(gea_eh_failed) {
      closePreservingThrow(object);
      GEA_EH_RETHROW_ANY(gea_eh_failed);
    } GEA_EH_END
  }
};

inline gea::Value argumentAt(const MethodArguments& arguments, std::size_t index) {
  return index < arguments->size() ? arguments->readElement(index) : gea::Value();
}

inline gea::Value requireCallback(const gea::Value& receiver, const MethodArguments& arguments) {
  const gea::Value callback = argumentAt(arguments, 0);
  if (callback.tag() == gea::Value::Tag::Function) return callback;
  if (isObject(receiver)) closePreservingThrow(receiver);
  gea::host::throwRuntimeError("TypeError", gea::host::detail::toString(callback) + " is not a function");
}

inline double requireLimit(const gea::Value& receiver, const MethodArguments& arguments) {
  const gea::Value stated = argumentAt(arguments, 0);
  const double limit = std::trunc(gea::dynamicToNumber(stated));
  if (limit >= 0) return limit;
  if (isObject(receiver)) closePreservingThrow(receiver);
  gea::host::throwRuntimeError("RangeError", gea::host::detail::toString(stated) + " must be positive");
}

inline gea::Value positionValue(double position) { return gea::Value::box(gea::Value::Tag::Number, position); }

struct LazyIterator {
  enum class Kind { Map, Filter, FlatMap, Take, Drop };

  Kind kind;
  DirectIterator source;
  gea::Value callback;
  double limit = 0;
  double position = 0;
  DirectIterator inner;
  bool finished = false;

  LazyIterator(Kind operation, DirectIterator underlying, gea::Value function, double count)
      : kind(operation), source(std::move(underlying)), callback(std::move(function)), limit(count) {}

  friend void geaTraceRefs(const LazyIterator& iterator, gea::detail::RefVisitor& visitor) {
    for (const gea::Value* held : {&iterator.source.object, &iterator.source.next, &iterator.callback, &iterator.inner.object, &iterator.inner.next})
      gea::detail::traceRefs(*held, visitor);
  }
  gea::Ref<void> viewAnchor() const { return {}; }
  bool dynamicViewValue(gea::Value& out) const;

  gea::Value apply(const gea::Value& value) {
    return source.closingOnThrow([&] { return callback.callAsFunction({value, positionValue(position++)}); });
  }

  Step advance() {
    if (finished) return Step{gea::Value(), true};
    const Step produced = produce();
    finished = produced.done;
    return produced;
  }

  Step produce() {
    if (kind == Kind::Take) {
      if (position >= limit) {
        close(source.object);
        return Step{gea::Value(), true};
      }
      position += 1;
      return source.advance();
    }
    if (kind == Kind::Drop)
      for (; position < limit; position += 1)
        if (source.advance().done) return Step{gea::Value(), true};
    for (;;) {
      if (inner.object.tag() != gea::Value::Tag::Undefined) {
        const Step nested = source.closingOnThrow([&] { return inner.advance(); });
        if (!nested.done) return nested;
        inner = {};
      }
      const Step step = source.advance();
      if (step.done || kind == Kind::Drop) return step;
      const gea::Value answer = apply(step.value);
      if (kind == Kind::Map) return Step{answer, false};
      if (kind == Kind::Filter) {
        if (gea::host::detail::toBoolean(answer)) return step;
        continue;
      }
      inner = source.closingOnThrow([&] {
        if (!isObject(answer)) throwNotIterable("flatMap mapper returned a non-iterable value");
        return DirectIterator::of(getIterator(answer));
      });
    }
  }

  void finish() {
    if (finished) return;
    finished = true;
    if (inner.object.tag() != gea::Value::Tag::Undefined) close(inner.object);
    close(source.object);
  }
};

inline gea::Ref<LazyIterator> lazyIteratorOf(const gea::Value& receiver) {
  if (receiver.payloadType() != gea::detail::payloadTypeTagFor<gea::Ref<LazyIterator>>())
    gea::host::throwRuntimeError("TypeError", "Iterator helper method called on incompatible receiver");
  return receiver.as<gea::Ref<LazyIterator>>();
}

template <LazyIterator::Kind Operation>
gea::Value lazily(void*, gea::Value receiver, MethodArguments arguments) {
  constexpr bool counts = Operation == LazyIterator::Kind::Take || Operation == LazyIterator::Kind::Drop;
  gea::Value callback;
  double limit = 0;
  if constexpr (counts) limit = requireLimit(receiver, arguments);
  else callback = requireCallback(receiver, arguments);
  return gea::Value::box(gea::Value::Tag::Object, gea::makeRef<LazyIterator>(Operation, DirectIterator::of(receiver), callback, limit));
}

inline gea::Value toArray(void*, gea::Value receiver, MethodArguments) {
  const DirectIterator source = DirectIterator::of(receiver);
  auto values = gea::makeRef<gea::ArrayObject<gea::Value>>();
  for (Step step = source.advance(); !step.done; step = source.advance()) gea::runtime::array::push(values, step.value);
  return gea::Value::box(gea::Value::Tag::Object, values);
}

template <typename Visit>
void visitEach(const gea::Value& receiver, const MethodArguments& arguments, Visit visit) {
  const gea::Value callback = requireCallback(receiver, arguments);
  const DirectIterator source = DirectIterator::of(receiver);
  double position = 0;
  for (Step step = source.advance(); !step.done; step = source.advance()) {
    const gea::Value answer = source.closingOnThrow([&] { return callback.callAsFunction({step.value, positionValue(position++)}); });
    if (!visit(step.value, answer)) continue;
    close(source.object);
    return;
  }
}

inline gea::Value forEach(void*, gea::Value receiver, MethodArguments arguments) {
  visitEach(receiver, arguments, [](const gea::Value&, const gea::Value&) { return false; });
  return gea::Value();
}

template <bool Sought>
gea::Value anyAnswers(void*, gea::Value receiver, MethodArguments arguments) {
  bool found = false;
  visitEach(receiver, arguments, [&](const gea::Value&, const gea::Value& answer) {
    return found = gea::host::detail::toBoolean(answer) == Sought;
  });
  return gea::Value::box(gea::Value::Tag::Boolean, found == Sought);
}

inline gea::Value find(void*, gea::Value receiver, MethodArguments arguments) {
  gea::Value match;
  visitEach(receiver, arguments, [&](const gea::Value& value, const gea::Value& answer) {
    if (!gea::host::detail::toBoolean(answer)) return false;
    match = value;
    return true;
  });
  return match;
}

inline gea::Value reduce(void*, gea::Value receiver, MethodArguments arguments) {
  const gea::Value reducer = requireCallback(receiver, arguments);
  const DirectIterator source = DirectIterator::of(receiver);
  double position = 0;
  gea::Value accumulated = argumentAt(arguments, 1);
  if (arguments->size() < 2) {
    const Step first = source.advance();
    if (first.done) gea::host::throwRuntimeError("TypeError", "Reduce of a done iterator with no initial value");
    accumulated = first.value;
    position = 1;
  }
  for (Step step = source.advance(); !step.done; step = source.advance())
    accumulated = source.closingOnThrow([&] { return reducer.callAsFunction({accumulated, step.value, positionValue(position++)}); });
  return accumulated;
}

inline void installIteratorHelpers(gea::Value& prototype) {
  using Kind = LazyIterator::Kind;
  installMethod(prototype, iteratorKey(), &receiverItself);
  installMethod(prototype, gea::PropertyKey::string("map"), &lazily<Kind::Map>);
  installMethod(prototype, gea::PropertyKey::string("filter"), &lazily<Kind::Filter>);
  installMethod(prototype, gea::PropertyKey::string("flatMap"), &lazily<Kind::FlatMap>);
  installMethod(prototype, gea::PropertyKey::string("take"), &lazily<Kind::Take>);
  installMethod(prototype, gea::PropertyKey::string("drop"), &lazily<Kind::Drop>);
  installMethod(prototype, gea::PropertyKey::string("toArray"), &toArray);
  installMethod(prototype, gea::PropertyKey::string("forEach"), &forEach);
  installMethod(prototype, gea::PropertyKey::string("some"), &anyAnswers<true>);
  installMethod(prototype, gea::PropertyKey::string("every"), &anyAnswers<false>);
  installMethod(prototype, gea::PropertyKey::string("find"), &find);
  installMethod(prototype, gea::PropertyKey::string("reduce"), &reduce);
}

inline bool LazyIterator::dynamicViewValue(gea::Value& out) const {
  static const gea::Value prototype = [] {
    gea::Value methods = gea::Value::object();
    installIteratorHelpers(methods);
    installMethod(methods, gea::PropertyKey::string("next"), [](void*, gea::Value receiver, MethodArguments) {
      const Step step = lazyIteratorOf(receiver)->advance();
      return iterationResult(step.value, step.done);
    });
    installMethod(methods, gea::PropertyKey::string("return"), [](void*, gea::Value receiver, MethodArguments) {
      lazyIteratorOf(receiver)->finish();
      return iterationResult(gea::Value(), true);
    });
    methods.freezeIntegrity();
    return methods;
  }();
  out = prototype;
  return true;
}

}  // namespace gea::runtime::iterator

namespace gea::detail {
template <>
inline constexpr const char* opaqueTextOf<gea::Ref<gea::runtime::iterator::LazyIterator>> = "Object [Iterator Helper] {}";
}

#endif
