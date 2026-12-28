const fs=require('node:fs'),path=require('node:path')
const file=path.join(process.env.LOCALAPPDATA||__dirname,'DotMonitor','history-v1.json')
const limit=64*1024*1024
let records,dirty=false,warning=''
const seen=new WeakMap()
const encode=rows=>JSON.stringify({format:'tokenpals-1',sessions:[...rows.values()]})
// Only aggregates travel between PCs. Never include log contents, paths or live status.
function summary(id,f){
  return {id,project:f.project||'Other',hours:[...f.hours||[]],groups:[...f.groups||[]],
    extra:Array.from(f.extra||[],([day,x])=>[day,x.prompts,x.lines,[...x.files],x.intervals])}
}
function check(ok){if(!ok)throw Error('Invalid Tokenpals history file.')}
const time=t=>Number.isSafeInteger(t)&&t>=Date.UTC(2000,0)&&t<Date.UTC(2100,0)
const label=s=>typeof s==='string'&&s.length<=512
const numbers=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&x>=0&&x<=Number.MAX_SAFE_INTEGER)
function parse(doc){
  check(doc?.format==='tokenpals-1'&&Array.isArray(doc.sessions))
  const rows=new Map()
  for(const {id,project,hours,groups,extra} of doc.sessions){
    check(typeof id==='string'&&/^(codex|claude):[a-f0-9]{64}$/.test(id)&&!rows.has(id)&&label(project))
    check([hours,groups,extra].every(Array.isArray))
    for(const [t,v] of hours)check(time(t)&&numbers(v,8))
    for(const [key,v] of groups){
      check(typeof key==='string'&&numbers(v,2))
      const [t,model,effort]=JSON.parse(key)
      check(time(t)&&label(model)&&label(effort))
    }
    for(const [day,p,l,files,ranges] of extra){
      check(label(day)&&time(Date.parse(day))&&new Date(day).toDateString()===day&&numbers([p,l],2))
      check(Array.isArray(files)&&files.every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))
      check(Array.isArray(ranges)&&ranges.every(r=>numbers(r,2)&&r.every(time)&&r[1]>=r[0]))
    }
    const row={id,project,hours,groups,extra}
    // Reject malformed map entries before changing any stored data.
    check(JSON.stringify(summary(id,restore(row)))===JSON.stringify(row))
    rows.set(id,row)
  }
  return rows
}
function restore(row){
  const days=new Map()
  for(const [t,v] of row.hours){
    const day=new Date(t).toDateString(),a=days.get(day)||[0,0,0,0,0]
    a.forEach((_,i)=>a[i]+=v[i]);days.set(day,a)
  }
  return {project:row.project,days,hours:new Map(row.hours),groups:new Map(row.groups),
    extra:new Map(row.extra.map(([day,prompts,lines,files,intervals])=>[day,{prompts,lines,files:new Set(files),intervals}]))}
}
function load(){
  if(records)return
  try{records=fs.existsSync(file)?parse(JSON.parse(fs.readFileSync(file,'utf8'))):new Map()}
  catch{warning='Saved history could not be read. The original file was left intact.'}
}
function persist(rows){
  fs.mkdirSync(path.dirname(file),{recursive:true})
  const tmp=file+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,encode(rows))
  fs.renameSync(tmp,file)
  dirty=false;warning=''
}
function merge(source,logs){
  load()
  if(!records)return logs
  const live=new Map()
  for(const f of logs){
    const id=source+':'+f.historyKey
    if(!f.historyKey||(!f.hours?.size&&!f.extra?.size))continue
    // The old Claude cache writes less often and can lag behind the last snapshot.
    if(f.saved&&records.has(id))continue
    live.set(id,f)
    if(seen.get(f)===f.end&&seen.has(f))continue
    seen.set(f,f.end)
    const row=summary(id,f)
    if(JSON.stringify(records.get(id))!==JSON.stringify(row)){records.set(id,row);dirty=true}
  }
  if(dirty)try{persist(records)}catch{warning='Could not save history. Check free space and folder permissions.'}
  logs=logs.filter(f=>!f.saved||live.has(source+':'+f.historyKey))
  for(const [id,row] of records)if(id.startsWith(source+':')&&!live.has(id))logs.push(restore(row))
  return logs
}
function backup(){
  load()
  if(!records)throw Error(warning)
  const raw=encode(records)
  if(Buffer.byteLength(raw)>limit)throw Error('Backup exceeds 64 MB.')
  return raw
}
function importHistory(doc){
  load()
  if(!records)throw Error(warning)
  let incoming
  try{incoming=parse(doc)}catch{throw Error('Invalid Tokenpals history file.')}
  const next=new Map(records)
  for(const [id,row] of incoming)if(!next.has(id))next.set(id,row)
  const added=next.size-records.size
  if(added){
    if(Buffer.byteLength(encode(next))>limit)throw Error('Combined history exceeds 64 MB.')
    persist(next);records=next
  }
  return added
}
module.exports={merge,backup,importHistory,limit,get warning(){return warning}}
