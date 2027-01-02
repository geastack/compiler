#ifndef GEA_INSPECT_H
#define GEA_INSPECT_H

#include <algorithm>
#include <cmath>
#include <map>
#include <optional>
#include <string>
#include <vector>

namespace gea::host::console::detail {

/** Node's `util.inspect` with the options `console.log` passes: depth 2, compact 3, 80 columns, 100 entries, 10000 characters. */
class Inspector {
 public:
  std::string format(const Value& value, int depth) {
    switch (value.tag()) {
      case Value::Tag::String: return quotedText(value.as<std::string>());
      case Value::Tag::BigInt: return value.as<BigInt>().toString() + "n";
      case Value::Tag::Symbol: return symbolToString(value.as<Symbol>());
      case Value::Tag::Number: return inspect(value.as<double>());
      case Value::Tag::Object:
      case Value::Tag::Function: return formatObject(value, depth);
      default: return host::detail::toString(value);
    }
  }

 private:
  static constexpr int maxDepth = 2;
  static constexpr int compactLevels = 3;
  static constexpr std::size_t lineWidth = 80;
  static constexpr std::size_t maxEntries = 100;
  static constexpr std::size_t maxCharacters = 10000;
  static constexpr std::size_t minSplitCharacters = 16;

  enum class Layout { Object, Array };

  struct Shape {
    std::string open = "{";
    std::string close = "}";
    std::string base;
    Layout layout = Layout::Object;
  };

  std::vector<const void*> seen_;
  std::map<const void*, std::size_t> circular_;
  std::size_t indentation_ = 0;
  int deepest_ = 0;

  static std::size_t lengthOf(const std::string& text) { return runtime::string::utf16Length(text); }

  static std::string plural(std::size_t count, const char* noun) {
    return std::to_string(count) + noun + (count > 1 ? "s" : "");
  }

  static std::string remainingText(std::size_t remaining) { return "... " + plural(remaining, " more item"); }

  static std::string escaped(const std::string& text) {
    const bool single = text.find('\'') != std::string::npos;
    const bool twice = text.find('"') != std::string::npos;
    const bool template_ = text.find('`') != std::string::npos || text.find("${") != std::string::npos;
    const char quote = !single ? '\'' : !twice ? '"' : !template_ ? '`' : '\'';
    std::string out(1, quote);
    for (std::size_t at = 0; at < text.size(); ++at) {
      const unsigned char unit = static_cast<unsigned char>(text[at]);
      const unsigned char next = at + 1 < text.size() ? static_cast<unsigned char>(text[at + 1]) : 0;
      const bool control = unit == 0xC2 && next >= 0x80 && next < 0xA0;
      if (unit == '\n') out += "\\n";
      else if (unit == '\t') out += "\\t";
      else if (unit == '\r') out += "\\r";
      else if (unit == '\b') out += "\\b";
      else if (unit == '\f') out += "\\f";
      else if (unit == '\\') out += "\\\\";
      else if (unit == '\'' && quote == '\'') out += "\\'";
      else if (unit < 0x20 || unit == 0x7F || control) {
        char spelled[5];
        std::snprintf(spelled, sizeof spelled, "\\x%02X", control ? next : unit);
        out += spelled;
        if (control) ++at;
      } else out += static_cast<char>(unit);
    }
    out += quote;
    return out;
  }

  std::string quotedText(const std::string& text) const {
    const std::size_t length = lengthOf(text);
    if (length > maxCharacters) {
      const std::string kept = runtime::string::slice(text, 0, static_cast<double>(maxCharacters));
      return quotedText(kept) + "... " + plural(length - maxCharacters, " more character");
    }
    const bool splits = length > minSplitCharacters && length + indentation_ + 4 > lineWidth;
    if (!splits) return escaped(text);
    std::string out;
    for (std::size_t from = 0; from < text.size();) {
      const std::size_t newline = text.find('\n', from);
      const std::size_t until = newline == std::string::npos ? text.size() : newline + 1;
      if (from != 0) out += " +\n" + std::string(indentation_ + 2, ' ');
      out += escaped(text.substr(from, until - from));
      from = until;
    }
    return out;
  }

  static bool isIdentifier(const std::string& key) {
    if (key.empty() || (key[0] >= '0' && key[0] <= '9')) return false;
    return std::all_of(key.begin(), key.end(), [](char unit) {
      return unit == '_' || (unit >= '0' && unit <= '9') || (unit >= 'a' && unit <= 'z') || (unit >= 'A' && unit <= 'Z');
    });
  }

  static std::string keyText(const PropertyKey& key) {
    if (key.isSymbol()) return symbolToString(Symbol(static_cast<std::uint32_t>(key.symbolId())));
    if (key.text() == "__proto__") return "['__proto__']";
    return isIdentifier(key.text()) ? key.text() : escaped(key.text());
  }

  std::string nested(const Value& value, int depth) {
    indentation_ += 2;
    std::string text = format(value, depth);
    indentation_ -= 2;
    return text;
  }

  std::string descriptorText(const Value& value, const PropertyKey& key, const PropertyDescriptor& descriptor, int depth) {
    if (!descriptor.isAccessor()) return nested(value.getProperty(key), depth);
    const bool reads = descriptor.getterValue.tag() == Value::Tag::Function || descriptor.get || descriptor.getIdentity != nullptr;
    const bool writes = descriptor.setterValue.tag() == Value::Tag::Function || descriptor.set || descriptor.setIdentity != nullptr;
    return reads ? (writes ? "[Getter/Setter]" : "[Getter]") : writes ? "[Setter]" : "undefined";
  }

  std::string propertyText(const Value& value, const PropertyKey& key, int depth) {
    PropertyDescriptor descriptor;
    if (!value.ownDescriptor(key, descriptor)) return keyText(key) + ": undefined";
    return keyText(key) + ": " + descriptorText(value, key, descriptor, depth);
  }

  static std::vector<PropertyKey> enumerableKeysOf(const Value& value, bool skipsIndexes) {
    std::vector<PropertyKey> keys;
    std::vector<PropertyKey> symbols;
    for (const PropertyKey& key : value.ownPropertyKeys()) {
      if (skipsIndexes && !key.isSymbol() && DynamicObject::arrayIndexOf(key.text()) != DynamicObject::kNotAnArrayIndex) continue;
      PropertyDescriptor descriptor;
      if (!value.ownDescriptor(key, descriptor) || !descriptor.enumerable) continue;
      (key.isSymbol() ? symbols : keys).push_back(key);
    }
    keys.insert(keys.end(), symbols.begin(), symbols.end());
    return keys;
  }

  static std::string nameOf(const Value& function) {
    const Value name = function.getProperty(PropertyKey::string("name"));
    return name.tag() == Value::Tag::String ? name.as<std::string>() : std::string();
  }

  static bool hasNullPrototype(const Value& value) {
    if (const auto ordinary = value.asDynamicObject()) return !ordinary->prototype() && ordinary->hasExplicitNullPrototype();
    if (const auto* native = gea::detail::findNativeExpando(value.identity())) {
      if (native->prototype()) return false;
      if (native->hasExplicitNullPrototype()) return true;
    }
    return value.intrinsicPrototype() == gea::detail::IntrinsicPrototype::Null;
  }

  static std::string constructorNameOf(const Value& value, const char* intrinsic) {
    const auto ordinary = value.asDynamicObject();
    const bool inherits = ordinary ? static_cast<bool>(ordinary->prototype())
                                   : value.intrinsicPrototype() == gea::detail::IntrinsicPrototype::Class;
    if (!inherits) return intrinsic;
    if (const char* stated = value.nativeConstructorName()) return stated;
    const Value constructor = value.getProperty(PropertyKey::string("constructor"));
    const std::string name = constructor.tag() == Value::Tag::Function ? nameOf(constructor) : std::string();
    return name.empty() ? intrinsic : name;
  }

  static std::string prefixOf(const Value& value, const char* intrinsic, const std::string& size = "") {
    if (hasNullPrototype(value)) return "[" + std::string(intrinsic) + size + ": null prototype] ";
    const std::string constructor = constructorNameOf(value, intrinsic);
    const Value tag = value.getProperty(PropertyKey::symbol(wellKnownSymbol(gea::detail::WellKnownSymbol::ToStringTag)));
    if (tag.tag() == Value::Tag::String && !tag.as<std::string>().empty() && tag.as<std::string>() != constructor)
      return constructor + size + " [" + tag.as<std::string>() + "] ";
    return constructor + size + " ";
  }

  static bool enumerates(const Value& value) {
    return value.isProxy() || value.isDynamicObject() || value.isArrayPayload() || value.isDynamicDictionaryPayload() ||
           value.isNativeFieldPayload();
  }

  static std::string functionText(const Value& value) {
    if (const auto text = value.nativeClassText()) return *text;
    const std::string source = host::detail::toString(value);
    const std::string name = nameOf(value);
    if (source.rfind("class", 0) == 0) return "[class " + (name.empty() ? "(anonymous)" : name) + "]";
    const bool async = source.rfind("async", 0) == 0;
    const std::string kind = async ? "AsyncFunction" : "Function";
    return "[" + kind + (name.empty() ? " (anonymous)" : ": " + name) + "]";
  }

  std::string formatObject(const Value& value, int depth) {
    if (host::isErrorValue(value)) return "[" + host::runtimeErrorString(value) + "]";
    if (value.tag() == Value::Tag::Function) return functionText(value);
    if (instanceOfDate(value)) {
      const auto& date = value.as<Ref<runtime::Date>>();
      return std::isnan(date->ms) ? "Invalid Date" : date->toISOString();
    }
    if (instanceOfRegExp(value)) {
      const auto& pattern = value.as<Ref<runtime::regex::Pattern>>();
      return "/" + pattern->source + "/" + pattern->flags;
    }
    if (std::find(seen_.begin(), seen_.end(), value.identity()) != seen_.end()) {
      const auto index = circular_.try_emplace(value.identity(), circular_.size() + 1).first->second;
      return "[Circular *" + std::to_string(index) + "]";
    }
    if (instanceOfMap(value)) return formatMap(value, depth);
    if (instanceOfSet(value)) return formatSet(value, depth);
    if (const auto element = typedArrayToStringTag(value); element.has_value()) return formatTypedArray(value, *element, depth);
    if (host::instanceOfPromise(value)) return formatPromise(value, depth);
    if (host::instanceOfArrayBuffer(value)) return formatArrayBuffer(value, depth);
    if (!enumerates(value)) return opaqueText(value);
    return value.isArrayPayload() ? formatArray(value, depth) : formatRecord(value, depth);
  }

  template <typename Entries>
  std::string enclosed(const Value& value, int depth, Shape shape, Entries entries) {
    const int level = depth + 1;
    seen_.push_back(value.identity());
    deepest_ = level;
    std::vector<std::string> output;
    entries(output, level);
    if (const auto found = circular_.find(value.identity()); found != circular_.end())
      shape.base = "<ref *" + std::to_string(found->second) + ">";
    seen_.pop_back();
    return reduced(std::move(output), shape, level);
  }

  static std::string beyondDepth(const std::string& prefix) { return "[" + prefix.substr(0, prefix.size() - 1) + "]"; }

  std::string formatRecord(const Value& value, int depth) {
    const std::vector<PropertyKey> keys = enumerableKeysOf(value, false);
    const std::string prefix = prefixOf(value, "Object");
    Shape shape;
    if (prefix != "Object ") shape.open = prefix + "{";
    if (keys.empty()) return shape.open + "}";
    if (depth > maxDepth) return hasNullPrototype(value) ? prefix.substr(0, prefix.size() - 1) : beyondDepth(prefix);
    return enclosed(value, depth, shape, [&](std::vector<std::string>& output, int level) {
      for (const PropertyKey& key : keys) output.push_back(propertyText(value, key, level));
    });
  }

  std::string formatArray(const Value& value, int depth) {
    const std::size_t length = value.dynamicArrayLength("console.log");
    const std::vector<PropertyKey> keys = enumerableKeysOf(value, true);
    const std::string prefix = prefixOf(value, "Array", "(" + std::to_string(length) + ")");
    const bool ordinary = prefix.rfind("Array(", 0) == 0;
    Shape shape{(ordinary ? std::string() : prefix) + "[", "]", "", Layout::Array};
    if (length == 0 && keys.empty()) return shape.open + "]";
    if (depth > maxDepth) return "[" + (ordinary ? std::string("Array") : prefix.substr(0, prefix.size() - 1)) + "]";
    return enclosed(value, depth, shape, [&](std::vector<std::string>& output, int level) {
      std::size_t index = 0;
      while (index < length && output.size() < maxEntries) {
        PropertyDescriptor descriptor;
        const PropertyKey key = PropertyKey::number(static_cast<double>(index));
        if (value.ownDescriptor(key, descriptor)) {
          output.push_back(descriptorText(value, key, descriptor, level));
          ++index;
          continue;
        }
        const std::size_t from = index;
        while (index < length && !value.ownDescriptor(PropertyKey::number(static_cast<double>(index)), descriptor)) ++index;
        output.push_back("<" + plural(index - from, " empty item") + ">");
      }
      if (index < length) output.push_back(remainingText(length - index));
      for (const PropertyKey& key : keys) output.push_back(propertyText(value, key, level));
    });
  }

  std::string formatTypedArray(const Value& value, const std::string& element, int depth) {
    const double length = value.getProperty(PropertyKey::string("length")).as<double>();
    const std::size_t size = static_cast<std::size_t>(length);
    Shape shape{element + "(" + std::to_string(size) + ") [", "]", "", Layout::Array};
    if (size == 0) return shape.open + "]";
    if (depth > maxDepth) return "[" + element + "]";
    return enclosed(value, depth, shape, [&](std::vector<std::string>& output, int) {
      const std::size_t shown = std::min(size, maxEntries);
      for (std::size_t index = 0; index < shown; ++index)
        output.push_back(inspect(value.getProperty(PropertyKey::number(static_cast<double>(index))).as<double>()));
      if (size > shown) output.push_back(remainingText(size - shown));
    });
  }

  std::string formatPromise(const Value& value, int depth) {
    using State = gea::detail::PromiseInspection::State;
    const gea::detail::PromiseInspection promise = gea::detail::inspectPromise(value);
    if (depth > maxDepth) return "[Promise]";
    return enclosed(value, depth, Shape{"Promise {"}, [&](std::vector<std::string>& output, int level) {
      if (promise.state == State::Pending) output.push_back("<pending>");
      else output.push_back((promise.state == State::Rejected ? "<rejected> " : "") + nested(promise.value, level));
    });
  }

  std::string formatArrayBuffer(const Value& value, int depth) {
    if (depth > maxDepth) return "[ArrayBuffer]";
    const auto& buffer = value.as<Ref<ArrayBuffer>>();
    return enclosed(value, depth, Shape{"ArrayBuffer {"}, [&](std::vector<std::string>& output, int) {
      static constexpr char digits[] = "0123456789abcdef";
      const std::size_t shown = std::min(buffer->size(), maxEntries);
      std::string contents = "[Uint8Contents]: <";
      for (std::size_t index = 0; index < shown; ++index) {
        if (index != 0) contents += ' ';
        const std::uint8_t byte = buffer->data()[index];
        contents += digits[byte >> 4];
        contents += digits[byte & 15];
      }
      if (buffer->size() > shown) contents += " " + remainingText(buffer->size() - shown).replace(remainingText(1).find("item"), 4, "byte");
      output.push_back(contents + ">");
      output.push_back("[byteLength]: " + std::to_string(buffer->size()));
    });
  }

  static std::string opaqueText(const Value& value) {
    if (const char* stated = value.opaqueText()) return stated;
    if (Value methods; value.nativeViewValue(methods))
      return methods.hasProperty(PropertyKey::string("throw")) ? "Object [Generator] {}" : "Object [Iterator] {}";
    return "[object Object]";
  }

  std::string formatMap(const Value& value, int depth) {
    const auto entries = gea::detail::unboxDynamicMap(value, "console.log");
    const std::string size = "Map(" + std::to_string(static_cast<std::size_t>(entries->size())) + ") {";
    if (entries->size() == 0) return size + "}";
    if (depth > maxDepth) return "[Map]";
    return enclosed(value, depth, Shape{size}, [&](std::vector<std::string>& output, int level) {
      std::size_t remaining = static_cast<std::size_t>(entries->size());
      for (const auto& entry : entries->entries()) {
        if (output.size() == maxEntries) break;
        std::string key = nested(entry.first, level);
        output.push_back(std::move(key) + " => " + nested(entry.second, level));
        --remaining;
      }
      if (remaining > 0) output.push_back(remainingText(remaining));
    });
  }

  std::string formatSet(const Value& value, int depth) {
    const auto members = gea::detail::unboxDynamicSet(value, "console.log");
    const std::string size = "Set(" + std::to_string(static_cast<std::size_t>(members->size())) + ") {";
    if (members->size() == 0) return size + "}";
    if (depth > maxDepth) return "[Set]";
    return enclosed(value, depth, Shape{size}, [&](std::vector<std::string>& output, int level) {
      std::size_t remaining = static_cast<std::size_t>(members->size());
      for (const auto& member : members->items()) {
        if (output.size() == maxEntries) break;
        output.push_back(nested(member, level));
        --remaining;
      }
      if (remaining > 0) output.push_back(remainingText(remaining));
    });
  }

  static std::size_t widthOf(const std::string& text) {
    std::size_t width = 0;
    for (std::size_t at = 0; at < text.size();) {
      const unsigned char lead = static_cast<unsigned char>(text[at]);
      const std::size_t units = lead < 0x80 ? 1 : lead < 0xE0 ? 2 : lead < 0xF0 ? 3 : 4;
      char32_t point = units == 1 ? lead : lead & (0xFF >> (units + 1));
      for (std::size_t unit = 1; unit < units && at + unit < text.size(); ++unit)
        point = (point << 6) | (static_cast<unsigned char>(text[at + unit]) & 0x3F);
      at += units;
      const auto within = [point](char32_t from, char32_t to) { return point >= from && point <= to; };
      if (within(0x300, 0x36F) || within(0x200B, 0x200F) || within(0x20D0, 0x20FF) || within(0xFE00, 0xFE0F)) continue;
      const bool wide = within(0x1100, 0x115F) || within(0x2E80, 0xA4CF) || within(0xAC00, 0xD7A3) || within(0xF900, 0xFAFF) ||
                        within(0xFE30, 0xFE6F) || within(0xFF00, 0xFF60) || within(0xFFE0, 0xFFE6) || within(0x1F300, 0x1F64F) ||
                        within(0x1F900, 0x1F9FF) || within(0x20000, 0x3FFFD);
      width += wide ? 2 : 1;
    }
    return width;
  }

  static bool isNumericText(const std::string& text) {
    if (text.find(':') != std::string::npos) return false;
    if (text == "NaN" || text == "Infinity" || text == "-Infinity") return true;
    const std::size_t digit = !text.empty() && text[0] == '-' ? 1 : 0;
    return digit < text.size() && text[digit] >= '0' && text[digit] <= '9';
  }

  std::vector<std::string> grouped(std::vector<std::string> output) const {
    const std::size_t separator = 2;
    const bool truncated = output.size() > maxEntries;
    const std::size_t shown = truncated ? output.size() - 1 : output.size();
    std::vector<std::size_t> widths(shown);
    std::size_t total = 0;
    std::size_t longest = 0;
    for (std::size_t index = 0; index < shown; ++index) {
      widths[index] = widthOf(output[index]);
      total += widths[index] + separator;
      longest = std::max(longest, widths[index]);
    }
    const std::size_t cell = longest + separator;
    const double share = static_cast<double>(total) / static_cast<double>(cell);
    if (cell * 3 + indentation_ >= lineWidth || (share <= 5 && longest > 6)) return output;
    const double bias = std::sqrt(static_cast<double>(cell) - static_cast<double>(total) / static_cast<double>(output.size()));
    const double biased = std::max(static_cast<double>(cell) - 3 - bias, 1.0);
    const double square = std::floor(std::sqrt(2.5 * biased * static_cast<double>(shown)) / biased + 0.5);
    const std::size_t columns = std::min({static_cast<std::size_t>(square), (lineWidth - indentation_) / cell,
                                          static_cast<std::size_t>(compactLevels * 4), std::size_t{15}});
    if (columns <= 1) return output;
    std::vector<std::size_t> columnWidths(columns);
    for (std::size_t index = 0; index < shown; ++index)
      columnWidths[index % columns] = std::max(columnWidths[index % columns], widths[index] + separator);
    const bool alignsRight = std::all_of(output.begin(), output.begin() + static_cast<std::ptrdiff_t>(shown), isNumericText);
    std::vector<std::string> rows;
    for (std::size_t from = 0; from < shown; from += columns) {
      const std::size_t until = std::min(from + columns, shown);
      std::string row;
      for (std::size_t index = from; index < until; ++index) {
        const bool last = index + 1 == until;
        const std::string padding(columnWidths[index - from] - widths[index] - separator, ' ');
        if (alignsRight) row += padding;
        row += output[index];
        if (last) continue;
        row += ", ";
        if (!alignsRight) row += padding;
      }
      rows.push_back(std::move(row));
    }
    if (truncated) rows.push_back(output.back());
    return rows;
  }

  static std::string joined(const std::vector<std::string>& output, const std::string& separator) {
    std::string text;
    for (std::size_t index = 0; index < output.size(); ++index) {
      if (index != 0) text += separator;
      text += output[index];
    }
    return text;
  }

  bool fitsOneLine(const std::vector<std::string>& output, const Shape& shape) const {
    std::size_t total = output.size() * 2 + indentation_ + lengthOf(shape.open) + lengthOf(shape.base) + 10;
    if (total + output.size() > lineWidth) return false;
    for (const std::string& entry : output) {
      if (entry.find('\n') != std::string::npos) return false;
      total += lengthOf(entry);
    }
    return total <= lineWidth;
  }

  std::string reduced(std::vector<std::string> output, const Shape& shape, int level) const {
    const std::size_t entries = output.size();
    if (shape.layout == Layout::Array && entries > 6) output = grouped(std::move(output));
    const std::string head = (shape.base.empty() ? "" : shape.base + " ") + shape.open;
    if (deepest_ - level < compactLevels && entries == output.size() && fitsOneLine(output, shape))
      return head + " " + joined(output, ", ") + " " + shape.close;
    const std::string line = "\n" + std::string(indentation_, ' ');
    return head + line + "  " + joined(output, "," + line + "  ") + line + shape.close;
  }
};

}  // namespace gea::host::console::detail

namespace gea::host::console {

inline std::string inspectObject(const Value& value) {
  if (host::isErrorValue(value)) return host::runtimeErrorString(value);
  return detail::Inspector().format(value, 0);
}

}  // namespace gea::host::console

#endif  // GEA_INSPECT_H
