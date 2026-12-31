// A board build compares strings four bytes a step when both are word-aligned
// and byte by byte otherwise, instead of the 64-bit word scan, and must order
// them exactly as the host does: by UTF-16 code unit.
#define GEA_EMBEDDED_CPP_BOARD 1
#define GEA_RUNTIME_COMPACT_CODE 1
#include "gea_runtime.h"

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <vector>

namespace {

struct Text {
  std::string bytes;
  std::vector<std::uint16_t> units;
};

// A surrogate half is stored as its own three-byte sequence, the way the
// runtime keeps a lone surrogate or two halves joined at run time.
void append(Text &text, std::uint32_t c) {
  std::string &o = text.bytes;
  if (c < 0x80) {
    o += char(c);
  } else if (c < 0x800) {
    o += char(0xC0 | c >> 6);
    o += char(0x80 | (c & 0x3F));
  } else if (c < 0x10000) {
    o += char(0xE0 | c >> 12);
    o += char(0x80 | ((c >> 6) & 0x3F));
    o += char(0x80 | (c & 0x3F));
  } else {
    o += char(0xF0 | c >> 18);
    o += char(0x80 | ((c >> 12) & 0x3F));
    o += char(0x80 | ((c >> 6) & 0x3F));
    o += char(0x80 | (c & 0x3F));
  }
  if (c < 0x10000) {
    text.units.push_back(std::uint16_t(c));
  } else {
    text.units.push_back(std::uint16_t(0xD800 | ((c - 0x10000) >> 10)));
    text.units.push_back(std::uint16_t(0xDC00 | ((c - 0x10000) & 0x3FF)));
  }
}

}  // namespace

int main() {
  const std::uint32_t points[] = {0x41,   0x7FF,  0xCFFF, 0xD000, 0xD7FF, 0xD800, 0xD83D, 0xDBFF, 0xDC00,
                                  0xDE00, 0xDFFF, 0xE000, 0xFF21, 0xFFFF, 0x10000, 0x1F600, 0x10FFFF};
  // Prefixes put the first differing byte before, at and past eight and sixteen bytes.
  const char *prefixes[] = {"", "abcdefg", "abcdefghijklmnop", "abcdefghijklmnopqrstuvw"};
  std::vector<Text> texts;
  for (const char *prefix : prefixes) {
    for (std::uint32_t first : points) {
      for (std::uint32_t second : points) {
        Text one{prefix, std::vector<std::uint16_t>(prefix, prefix + std::strlen(prefix))};
        append(one, first);
        texts.push_back(one);
        append(one, second);
        texts.push_back(one);
      }
    }
  }
  // The same bytes one past an aligned start, which the word scan must not read.
  std::vector<std::string> shifted;
  for (const Text &text : texts) shifted.push_back("_" + text.bytes);
  unsigned failures = 0;
  for (const Text &left : texts) {
    for (std::size_t i = 0; i < texts.size(); ++i) {
      const Text &right = texts[i];
      const bool want = std::lexicographical_compare(left.units.begin(), left.units.end(), right.units.begin(), right.units.end());
      if (gea::runtime::string::isLessThan(left.bytes, right.bytes) != want && ++failures <= 10)
        std::fprintf(stderr, "isLessThan(%s, %s) != %d\n", left.bytes.c_str(), right.bytes.c_str(), want);
      if (gea::runtime::string::isLessThan(left.bytes, std::string_view(shifted[i]).substr(1)) != want && ++failures <= 10)
        std::fprintf(stderr, "isLessThan(%s, shifted %s) != %d\n", left.bytes.c_str(), right.bytes.c_str(), want);
    }
  }
  // '\uFFFF' < '\u{1F600}' is false; a lone high surrogate orders before the astral character it begins.
  if (gea::runtime::string::isLessThan("\xEF\xBF\xBF", "\xF0\x9F\x98\x80")) ++failures;
  if (!gea::runtime::string::isLessThan("\xED\xA0\xBD", "\xF0\x9F\x98\x80")) ++failures;
  if (failures != 0) {
    std::fprintf(stderr, "%u failures\n", failures);
    return 1;
  }
}
