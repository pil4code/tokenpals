// Optional Claude Code status line. Only window readings leave this process.
// https://code.claude.com/docs/en/statusline
const fs=require('node:fs'),path=require('node:path')
const target=path.join(process.env.LOCALAPPDATA||__dirname,'DotMonitor','claude-limits.json')
function windows(raw,now){
  const result=[]
  for(const [slot,minutes] of [['five_hour',300],['daily',1440],['seven_day',10080]]){
    const w=raw?.[slot]
    if(!Number.isFinite(w?.used_percentage)||w.used_percentage<0||!Number.isSafeInteger(w.resets_at))continue
    const reset=w.resets_at*1000
    if(reset>now&&reset<=now+minutes*60000+60000)result.push({slot,minutes,reset,used:w.used_percentage})
  }
  return result
}
function read(now){
  try{
    const {at,limits}=JSON.parse(fs.readFileSync(target,'utf8'))
    if(Number.isSafeInteger(at)&&at<=now)return windows(limits,now).map(w=>({...w,at}))
  }catch{}
  return []
}
function publish(input){
  const at=Date.now(),limits={},lines=[]
  for(const w of windows(input.rate_limits,at)){
    limits[w.slot]={used_percentage:w.used,resets_at:w.reset/1000}
    lines.push((w.minutes===300?'5h':w.minutes===1440?'Day':'7d')+' '+Math.max(0,100-w.used).toFixed(0)+'% left')
  }
  fs.mkdirSync(path.dirname(target),{recursive:true})
  const tmp=target+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,JSON.stringify({at,limits}))
  fs.renameSync(tmp,target)
  console.log(lines.join(' | ')||'Claude Code')
}
if(require.main===module){
  let raw=''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data',chunk=>raw+=chunk)
  process.stdin.on('end',()=>{try{publish(JSON.parse(raw))}catch{console.log('Claude Code')}})
}
module.exports={read}
