#include "gea_runtime.h"
#include <cassert>
#include <cmath>

static void checkUnits(const std::string &text) {
  using namespace gea::runtime::string;
  // Independent scalar reference, including the runtime's permissive decoding
  // of truncated input, WTF-8 surrogates and malformed continuation bytes.
  std::u16string expected;
  for (std::size_t i = 0; i < text.size();) {
    std::size_t width = 0;
    const auto cp = decodeCodePointAt(text, i, width);
    if (cp >= 0x10000 && cp <= 0x10ffff) {
      expected.push_back(static_cast<char16_t>(0xd800 + ((cp - 0x10000) >> 10)));
      expected.push_back(static_cast<char16_t>(0xdc00 + (cp & 1023)));
    } else expected.push_back(static_cast<char16_t>(cp));
    i += width;
  }
  assert(utf16CodeUnits(text) == expected);
  const auto regex = utf16RegexUnits(text);
  assert(regex.size() == expected.size());
  for (std::size_t i = 0; i < expected.size(); ++i) assert(regex[i] == static_cast<gea::runtime::RegexUnit>(expected[i]));
  // Metadata counts individual leading bytes even on malformed inputs.
  std::size_t count = 0, prefix = 0;
  for (const unsigned char c : text) {
    if ((c & 0xc0) != 0x80) count += (c & 0xf8) == 0xf0 ? 2 : 1;
  }
  while (prefix < text.size() && static_cast<unsigned char>(text[prefix]) < 128) ++prefix;
  const auto meta = utf16Metadata(text);
  assert(meta.units == count && meta.basicLatin == (prefix == text.size()));
  for (std::size_t end = 0; end <= text.size(); ++end) {
    assert(asciiPrefixLength(text, end) == std::min(end, prefix));
    if (end <= prefix) assert(substringUtf16(text, end / 2, end) == text.substr(end / 2, end - end / 2));
  }
}

int main() {
  for (std::size_t n = 0; n <= 130; ++n) {
    std::string prefix(n, 'x');
    if (n) prefix[n / 2] = '\0';
    checkUnits(prefix);
    const auto mixed = prefix + "\xf0\x9f\x98\x80" + std::string(135, 'a') + "\xc3\xa9";
    assert(gea::runtime::string::substringUtf16(mixed, n + 1, n + 137) == "\xed\xb8\x80" + std::string(135, 'a'));
    assert(gea::runtime::string::substringUtf16(mixed, n + 67, n + 138) == std::string(70, 'a') + "\xc3\xa9");
    for (const std::string part : {"\xc3\xa9", "\xf0\x9f\x98\x80", "\xed\xa0\x80", "\xed\xbf\xbf",
                                   "\x80", "\xff", "\xf7\xbf\xbf\xbf", "\xe2\x82", "\xf0\x9f", "\xc0\x80"}) {
      checkUnits(prefix + part);
      checkUnits(prefix + part + std::string(73, 'y'));
    }
  }
  // Every short length and byte position, including the overlapping-load
  // boundaries (one word to eight bytes, two overlapping words to sixteen), must classify exactly; byte values cover NUL and high bits.
  for (std::size_t length = 0; length <= 18; ++length) {
    std::string text(length, 'x');
    assert(gea::runtime::string::isShortBasicLatin(text) == (length <= 16));
    for (std::size_t index = 0; index < length; ++index) {
      for (unsigned byte = 0; byte < 256; ++byte) {
        text[index] = static_cast<char>(byte);
        assert(gea::runtime::string::isShortBasicLatin(text) == (length <= 16 && byte < 128));
      }
      text[index] = 'x';
    }
  }

  using namespace gea::runtime::string;
  const CodeUnit absent{};
  assert(!(absent == absent) && absent != absent);
  assert(!(absent == 65536) && !(absent == std::numeric_limits<double>::quiet_NaN()));
  for (std::uint32_t code : {0u, 127u, 233u, 65533u, 65535u}) {
    const CodeUnit value{code};
    assert(value == code && code == value && value == value);
    assert(value != static_cast<double>(code) + 0.5);
    assert(static_cast<double>(value) == code);
  }
  // Same allocation, size and prefix; only the suffix changes UTF-16 length.
  std::string reused = "abcdefghij";
  assert(utf16Length(reused) == 10);
  reused[8] = '\xc3'; reused[9] = '\xa9';
  assert(utf16Length(reused) == 9);
  assert(charCodeAt(reused, 8) == 233);
  assert(std::isnan(charCodeAt(reused, 9)));
  reused[8] = 'i'; reused[9] = 'j';
  assert(utf16Length(reused) == 10);
  assert(charCodeAt(reused, 9) == 'j');

  for (const std::string text : {std::string(), std::string("ascii"), std::string("a\xc3\xa9\xf0\x9f\x98\x80z"), std::string("\xed\xa0\x80")}) {
    auto metadata = utf16Metadata(text);
    // Sequential, backward, repeated, fractional and out-of-range reads.
    for (double index : {0., 1., 2., 3., 4., 2., 1., -1., -0.5, 0.5, 100.,
        std::numeric_limits<double>::infinity(), std::numeric_limits<double>::quiet_NaN()}) {
      const double expected = charCodeAt(text, index);
      const double actual = charCodeAtWithMetadata(text, index, metadata.units, metadata.basicLatin, metadata.cursor);
      assert((std::isnan(expected) && std::isnan(actual)) || expected == actual);
    }
    for (long long index = -1; index <= static_cast<long long>(metadata.units); ++index) {
      const double expected = charCodeAt(text, static_cast<double>(index));
      const double actual = charCodeAtWithMetadata(text, index, metadata.units, metadata.basicLatin, metadata.cursor);
      assert((std::isnan(expected) && std::isnan(actual)) || expected == actual);
    }
  }
}
