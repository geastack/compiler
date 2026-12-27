// Generated from cli/src/manifest-targets.mjs by node cli/scripts/sync-manifest-targets.mjs --write
// An object carries build settings. Only an explicit opt-out disables it.
export function targetSetting(targets, name) {
  if (Array.isArray(targets)) return targets.includes(name)
  const value = targets?.[name]
  if (value && typeof value === 'object' && !Array.isArray(value)) return value.enabled === false ? false : value
  return value === true
}
