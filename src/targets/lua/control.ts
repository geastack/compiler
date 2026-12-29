import type { IrBlockId, IrBody, IrIteratorCloseRegion } from '../../ir/model.js'

// Keep the normal goto path for ordinary functions. For protected regions,
// block closures return the next label, or nil plus the actual return value.
// pcall can then distinguish a JavaScript throw from any ordinary transfer.
export function protectedEntry(
  body: IrBody,
  label: (id: IrBlockId) => string,
  multiple = false,
  loops: readonly { region: IrIteratorCloseRegion; cursor: string }[] = []
) {
  const name = (id: IrBlockId | null) => (id ? '"' + label(id) + '"' : 'nil')
  const regions = body.tryRegions.map((r) => {
    const exits = [...(r.externalTransferTargets ?? []), ...(r.join ? [r.join] : [])].map((id) => label(id) + '=true')
    return (
      label(r.tryEntry) +
      '={handler=' +
      name(r.catchEntry) +
      ', final=' +
      name(r.finallyEntry) +
      ', finish=' +
      name(r.finallyExit) +
      ', stop={' +
      exits.join(',') +
      '}}'
    )
  })
  // The head and the body are one certified region. Only a completion
  // leaving the body closes it. A failure during next() propagates as-is.
  for (const { region, cursor } of loops) {
    const members = new Set(region.blocks)
    const targets = (ids: readonly IrBlockId[]) => ids.map((id) => label(id) + '=true').join(',')
    const exits = body.blockOrder.filter((id) => id === region.entry || !members.has(id))
    regions.push(
      `${label(region.entry)}={body=${name(region.bodyEntry)},stop={${targets(exits)}},dismiss={${targets(region.dismissTargets)}},close=function() ${cursor}:close() end}`
    )
  }
  return `local regions = {${regions.join(',')}}
local function run(pc,stop,skip,caught,loop)
  while pc do
    if not skip and stop and stop[pc] then return pc end
    if loop and pc==loop.body then loop.entered=true end
    local region = not skip and regions[pc]
    skip = false
    local dest,result
    if region and region.close then
      region.entered=false
      local ok
      ok,dest,result=pcall(run,pc,region.stop,true,nil,region)
      if not ok then
        if region.entered then pcall(region.close) end
        error(dest,0)
      end
      if region.entered and not region.dismiss[dest] then region.close() end
    elseif region then
      local ok
      ok,dest,result = pcall(run,pc,region.stop,true)
      if not ok and region.handler then
        ok,dest,result = pcall(run,region.handler,region.stop,false,dest)
      end
      if region.final then
        local finalStop = region.finish and {[region.finish]=true} or {}
        local transfer,v = run(region.final,finalStop,false)
        if transfer == nil or transfer ~= region.finish then return transfer,v end
      end
      if not ok then error(dest,0) end
    else
      dest,result = blocks[pc](caught)
    end
    if dest == nil then return nil,result end
    pc = dest
  end
end
local _,result=run(${name(body.entry)})
return ${multiple ? 'returnMultiple(result)' : 'result'}`
}

export const generatorPrelude = `local function generator(fn)
  return function(...)
    local args = table.pack(...)
    local thread = coroutine.create(function() return fn(table.unpack(args,1,args.n)) end)
    return {
      next = function(_,v)
        if coroutine.status(thread) == "dead" then return {done=true} end
        local ok,value = coroutine.resume(thread,v)
        if not ok then error(value,0) end
        return {done=coroutine.status(thread)=="dead",value=value}
      end,
      close = function() coroutine.close(thread) end
    }
  end
end`

export const iteratorPrelude = `local function stringIterator(s)
  local pos=1
  return {next=function()
    if pos>#s then return {done=true} end
    local first=pos
    pos=utf8.offset(s,2,first) or (#s+1)
    return {done=false,value=s:sub(first,pos-1)}
  end}
end`

// Return the index first so an undefined element (nil) does not stop Lua's
// generic for loop. The enclosing module binds collectionTag only when used.
export function iterablePrelude(collections: boolean) {
  return `iterableItems=function(source)
    local i=-1.0
    if type(source)=="string" then source=stringIterator(source) end
    ${collections ? 'if getmetatable(source)==collectionTag then source=collection.iterator(source) end' : ''}
    return function()
      i=i+1.0
      if source.next then
        local step=source:next()
        if not step.done then return i,step.value end
      elseif i<source.length then return i,source[i] end
    end
  end`
}
