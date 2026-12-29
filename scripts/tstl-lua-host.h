#pragma once
#include "gea_runtime.h"
#include <lua.hpp>
#include <memory>
#include <type_traits>
#include <unordered_map>

namespace gea_fixture {
class LuaHost {
  std::unique_ptr<lua_State, decltype(&lua_close)> state{luaL_newstate(), lua_close};
  void push(double n) { lua_pushnumber(state.get(), n); }
  void push(bool b) { lua_pushboolean(state.get(), b); }
  void push(const std::string& str) { lua_pushlstring(state.get(), str.data(), str.size()); }
  // Only an explicitly dynamic Lua host contract (require returning any)
  // uses Value. The ordinary typed wrappers bypass this path entirely.
  using V = gea::Value;
  using Arguments = gea::Ref<gea::ArrayObject<V>>;
  struct Function { LuaHost* host; int index; };
  std::unordered_map<const void*, V> identities;
  // The upstream library exports well-known symbols as unique tables.
  // Identify them by reference, never by a table's stringification.
  std::unordered_map<const void*, gea::Symbol> symbols;
  void registerSymbols(lua_State* vm) {
    if (!lua_istable(vm, -1)) return;
    lua_getfield(vm, -1, "Symbol");
    if (lua_istable(vm, -1)) {
      using Known = gea::detail::WellKnownSymbol;
      auto bind = [&](const char* key, Known name) {
        lua_getfield(vm, -1, key);
        if (lua_istable(vm, -1)) {
          symbols.emplace(lua_topointer(vm, -1), gea::wellKnownSymbol(name));
          luaL_ref(vm, LUA_REGISTRYINDEX);
        } else lua_pop(vm, 1);
      };
      bind("iterator", Known::Iterator);
      bind("species", Known::Species);
      bind("toStringTag", Known::ToStringTag);
      bind("hasInstance", Known::HasInstance);
      bind("dispose", Known::Dispose);
      bind("asyncDispose", Known::AsyncDispose);
    }
    lua_pop(vm, 1);
  }
  gea::PropertyKey exportKey(lua_State* vm) {
    if (lua_type(vm, -2) == LUA_TSTRING) {
      size_t size;
      const auto bytes = lua_tolstring(vm, -2, &size);
      return gea::PropertyKey::string(std::string(bytes, size));
    }
    if (auto key = symbols.find(lua_topointer(vm, -2)); key != symbols.end())
      return gea::PropertyKey::symbol(key->second);
    gea::host::throwRuntimeError("TypeError", "Expected a named or symbol Lua export");
  }
  void push(const V& arg) {
    switch (arg.tag()) {
      case V::Tag::Number: return push(arg.as<double>());
      case V::Tag::Boolean: return push(arg.as<bool>());
      case V::Tag::String: return push(arg.as<std::string>());
      case V::Tag::Undefined: case V::Tag::Null: lua_pushnil(state.get()); return;
      default: gea::host::throwRuntimeError("TypeError", "Expected a scalar Lua argument");
    }
  }
  static V apply(void* environment, Arguments args) {
    alignas(void*) unsigned char slot[sizeof(void*)];
    auto& fn = *gea::unpackEnvironment<Function>(environment, slot);
    auto vm = fn.host->state.get();
    lua_rawgeti(vm, LUA_REGISTRYINDEX, fn.index);
    lua_pushnil(vm); // TSTL implicit self of a detached module function
    for (size_t i = 0; i < args->size(); ++i) fn.host->push(args->at(i));
    fn.host->check(lua_pcall(vm, 1 + args->size(), 1, 0));
    return fn.host->readDynamic(vm);
  }
  V readDynamic(lua_State* vm) {
    switch(lua_type(vm, -1)) {
      case LUA_TNIL: lua_pop(vm, 1); return {};
      case LUA_TBOOLEAN: return V::box(V::Tag::Boolean, read<bool>(vm));
      case LUA_TNUMBER: return V::box(V::Tag::Number, read<double>(vm));
      case LUA_TSTRING: return V::box(V::Tag::String, read<std::string>(vm));
      case LUA_TFUNCTION: case LUA_TTABLE: break;
      default: gea::host::throwRuntimeError("TypeError", "Unsupported Lua module value");
    }
    const auto key = lua_topointer(vm, -1);
    if (auto it = symbols.find(key); it != symbols.end()) {
      lua_pop(vm, 1);
      return V::box(V::Tag::Symbol, it->second);
    }
    if (auto it = identities.find(key); it != identities.end()) {
      lua_pop(vm, 1);
      return it->second;
    }
    // Root the source until this per-fixture VM closes.
    lua_pushvalue(vm, -1);
    const int ref = luaL_ref(vm, LUA_REGISTRYINDEX);
    if (lua_isfunction(vm, -1)) {
      lua_pop(vm, 1);
      auto callable = gea::CallableObject<V(Arguments)>(&apply, gea::packEnvironment(Function{this, ref}));
      return identities[key] = V::boxCallable<0>(callable);
    }
    auto object = V::object();
    identities[key] = object;
    lua_pushnil(vm);
    while (lua_next(vm, -2)) {
      auto name = exportKey(vm);
      object.setProperty(name, readDynamic(vm));
    }
    lua_pop(vm, 1);
    return object;
  }
  void check(int status) {
    if (status == 0) return;
    const auto text = lua_tostring(state.get(), -1);
    std::string message = text ? text : "Lua module error";
    lua_pop(state.get(), 1);
    gea::host::throwRuntimeError("Error", message);
  }

 public:
  explicit LuaHost(const char* modules) {
    if (!state) throw std::bad_alloc();
    luaL_openlibs(state.get());
    check(luaL_loadstring(state.get(), modules));
    check(lua_pcall(state.get(), 0, 0, 0));
  }
  bool hasTraceback() {
    auto vm = state.get();
    const int top = lua_gettop(vm);
    lua_getglobal(vm, "debug");
    if (lua_istable(vm, -1)) lua_getfield(vm, -1, "traceback");
    const bool present = lua_gettop(vm) == top + 2 && lua_isfunction(vm, -1);
    lua_settop(vm, top);
    return present;
  }
  // Apply the fixture's explicitly declared _G writes before loading Lua.
  void writeGlobals(const V& globals) {
    for (const auto& key : globals.ownPropertyKeys()) {
      push(globals.getProperty(key));
      lua_setglobal(state.get(), key.text().c_str());
    }
  }
  V requireModule(const std::string& module) {
    auto vm = state.get();
    lua_getglobal(vm, "require");
    push(module);
    check(lua_pcall(vm, 1, 1, 0));
    if (module == "lualib_bundle" && symbols.empty()) registerSymbols(vm);
    return readDynamic(vm);
  }
  template<class T, class... Args>
  T call(const char* name, const Args&... args) {
    auto vm = state.get();
    lua_getglobal(vm, name);
    (push(args), ...);
    check(lua_pcall(vm, sizeof...(args), std::is_void_v<T> ? 0 : 1, 0));
    if constexpr (std::is_same_v<T, V>) return readDynamic(vm);
    else if constexpr (!std::is_void_v<T>) return read<T>(vm);
  }
 private:
  template<class T>
  T read(lua_State* vm) {
    constexpr int expected = std::is_same_v<T, std::string> ? LUA_TSTRING :
                             std::is_same_v<T, bool> ? LUA_TBOOLEAN : LUA_TNUMBER;
    if (lua_type(vm, -1) != expected) {
      lua_pop(vm, 1);
      gea::host::throwRuntimeError("TypeError", "Lua module returned an unexpected type");
    }
    T result;
    if constexpr (std::is_same_v<T, std::string>) {
      size_t size;
      const auto bytes = lua_tolstring(vm, -1, &size);
      result.assign(bytes, size);
    } else if constexpr (std::is_same_v<T, bool>) result = lua_toboolean(vm, -1);
    else result = lua_tonumber(vm, -1);
    lua_pop(vm, 1);
    return result;
  }
};
}
