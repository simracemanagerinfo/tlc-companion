import {evaluateMaintenance,productionAtHealth} from './maintenance.mjs'
import {catalogByType,getPorts} from './catalog.mjs'
const finite=x=>typeof x==='number'&&Number.isFinite(x)
const pos=x=>finite(x)&&x>=0
const bounded=x=>pos(x)&&x<=1e12
const by=(a,b)=>a.localeCompare(b)
const eps=1e-8
const value=(x,scale=1)=>scale===0?0:pos(x)?x*scale:null
const sum=xs=>xs.some(x=>x===null)?null:xs.reduce((a,b)=>a+b,0)
const numberParams=['activeKW','idleKW','productionKW','capacityKWh','initialKWh','minKWh','maxChargeKW','maxDischargeKW','capacityL','initialL','ratePerHour','maxChargeRate','maxDischargeRate','chargeEfficiency','dischargeEfficiency']
const invalid=(items)=>items.filter(x=>!bounded(x))
export function checkConnection(project,c){
 const errors=[]
 const a=project?.nodes?.find(n=>n?.id===c?.from?.nodeId), b=project?.nodes?.find(n=>n?.id===c?.to?.nodeId)
 const from=a&&getPorts(a).find(p=>p.id===c.from.portId), to=b&&getPorts(b).find(p=>p.id===c.to.portId)
 if(!from||!to)errors.push('Connection has an unknown endpoint')
 else{
  if(a.id===b.id)errors.push('Cannot connect a node to itself')
  if(!from.resource||from.resource!==to.resource)errors.push('Incompatible resources')
  if(from.direction==='in'||to.direction==='out')errors.push('Incompatible port directions')
 }
 const duplicate=project?.connections?.some(e=>e?.id!==c?.id&&((e?.from?.nodeId===c?.from?.nodeId&&e.from?.portId===c?.from?.portId&&e?.to?.nodeId===c?.to?.nodeId&&e.to?.portId===c?.to?.portId)||(e.to?.nodeId===c?.from?.nodeId&&e.to?.portId===c?.from?.portId&&e.from?.nodeId===c?.to?.nodeId&&e.from?.portId===c?.to?.portId)))
 if(duplicate)errors.push('Duplicate connection')
 return {valid:!errors.length,errors}
}
export function validateProject(project){
 const errors=[],warnings=[]
 if(!project||typeof project!=='object')return {valid:false,errors:['Missing project'],warnings}
 if(project.schemaVersion!==1)errors.push('Unsupported schema version')
 if(!Array.isArray(project.nodes)||!Array.isArray(project.connections))return {valid:false,errors:[...errors,'Nodes and connections must be arrays'],warnings}
 if(project.nodes.length>250||project.connections.length>1000)return {valid:false,errors:['Project exceeds 250 nodes or 1000 connections'],warnings}
 let portCount=0
 for(const k of ['hours','margin','dayHours','nightHours','windFactor','solarFactor']){
  const v=project[k]
  if(v!==null&&v!==undefined&&(!bounded(v)||(['windFactor','solarFactor'].includes(k)&&v>1)))errors.push('Invalid project parameter: '+k)
 }
 if(project.hours>8760)errors.push('Simulation horizon exceeds 8760 hours')
 if(pos(project.dayHours)&&pos(project.nightHours)&&project.dayHours+project.nightHours<=0)errors.push('Day/night period must be positive')
 const ids=new Set(), links=new Set()
 for(const n of project.nodes){
  if(!n||typeof n.id!=='string'||!n.id||ids.has(n.id)){errors.push('Missing or duplicate node ID');continue}
  ids.add(n.id)
  if(!catalogByType[n.type]){errors.push('Unknown machine type: '+n.type);continue}
  if(!Number.isSafeInteger(n.quantity)||n.quantity<1||n.quantity>100000)errors.push(n.id+': quantity must be an integer from 1 to 100000')
  if(!pos(n.utilization)||n.utilization>1)errors.push(n.id+': utilization must be 0..1')
  if(typeof n.enabled!=='boolean')errors.push(n.id+': enabled must be boolean')
  if(!n.params||typeof n.params!=='object'){errors.push(n.id+': missing parameters');continue}
  for(const k of numberParams){
   const v=n.params[k]
   if(v!==null&&v!==undefined&&(!bounded(v)||(['chargeEfficiency','dischargeEfficiency'].includes(k)&&(v<=0||v>1))))errors.push(n.id+': invalid '+k)
  }
  for(const key of ['inputs','outputs']){
   const obj=n.params[key]
   if(obj!==undefined&&(obj===null||typeof obj!=='object'||Array.isArray(obj)))errors.push(n.id+': invalid '+key)
   else for(const [r,v] of Object.entries(obj??{}))if(!r||v!==null&&!bounded(v))errors.push(n.id+': invalid rate '+r)
  }
  const p=n.params
  portCount+=getPorts(n).length
  if(n.type==='tank'&&pos(p.initialL)&&pos(p.capacityL)&&p.initialL>p.capacityL)errors.push(n.id+': initial level exceeds capacity')
  if(n.type==='battery'&&pos(p.initialKWh)&&pos(p.capacityKWh)&&p.initialKWh>p.capacityKWh)errors.push(n.id+': initial energy exceeds capacity')
  if(n.type==='battery'&&pos(p.minKWh)&&pos(p.capacityKWh)&&p.minKWh>p.capacityKWh)errors.push(n.id+': minimum exceeds capacity')
  if(['tank','source','sink'].includes(n.type)&&(typeof p.resource!=='string'||!p.resource))errors.push(n.id+': resource is required')
  if(Object.values(n.provenance??{}).some(p=>p?.status==='verified'&&project.build&&p.build!==project.build))warnings.push(n.id+': verified data belongs to another build')
 }
 if(portCount>2000)errors.push('Project exceeds 2000 ports')
 for(const c of project.connections){
  if(!c||typeof c.id!=='string'||!c.id||links.has(c.id)){errors.push('Missing or duplicate connection ID');continue}
  links.add(c.id)
  errors.push(...checkConnection(project,c).errors.map(e=>c.id+': '+e))
 }
 return {valid:!errors.length,errors,warnings}
}
export function sizeBatteries({loadKW,hours,margin=0,usableKWh,maxDischargeKW=null}={}){
 if(invalid([loadKW,hours,margin,usableKWh]).length||usableKWh===0)return {count:null,required:null,energyCount:null,powerCount:null,reason:'invalid or missing data'}
 const required=loadKW*hours*(1+margin)
 const energyCount=Math.ceil(required/usableKWh)
 const powerCount=pos(maxDischargeKW)?(maxDischargeKW>0?Math.ceil(loadKW/maxDischargeKW):loadKW===0?0:null):null
 return {required,requiredKWh:required,energyCount,powerCount,count:maxDischargeKW===0&&loadKW>0?null:Math.max(energyCount,powerCount??0),powerVerified:powerCount!==null,reason:powerCount===null?'discharge capacity unknown or insufficient':null}
}
export function sizeGenerators({loadKW,unitKW,factor,margin=0}={}){
 if(invalid([loadKW,unitKW,factor,margin]).length||factor>1||unitKW*factor<=0)return {count:loadKW===0?0:null,required:null,reason:'invalid or zero effective output'}
 const required=loadKW*(1+margin)
 return {count:Math.ceil(required/(unitKW*factor)),required,unitEffectiveKW:unitKW*factor}
}
export function sizeStorage({ratePerHour,hours,capacity,initial=0,margin=0}={}){
 if(invalid([ratePerHour,hours,capacity,initial,margin]).length||capacity===0||initial>capacity)return {count:null,required:null,reason:'invalid or missing data'}
 const required=ratePerHour*hours*(1+margin)
 const freeCapacityPerUnit=capacity-initial
 return {count:required===0?0:freeCapacityPerUnit>0?Math.ceil(required/freeCapacityPerUnit):null,required,freeCapacityPerUnit}
}
export function sizeSolarDaily({dayLoadKW,nightLoadKW,dayHours,nightHours,unitKW,solarFactor,margin=0,chargeEfficiency=1,dischargeEfficiency=1}={}){
 if(invalid([dayLoadKW,nightLoadKW,dayHours,nightHours,unitKW,solarFactor,margin,chargeEfficiency,dischargeEfficiency]).length||dayHours===0||unitKW===0||solarFactor===0||solarFactor>1||chargeEfficiency<=0||chargeEfficiency>1||dischargeEfficiency<=0||dischargeEfficiency>1)return {count:null,reason:'invalid or missing data'}
 const requiredStorageKWh=nightLoadKW*nightHours*(1+margin)/dischargeEfficiency
 const requiredChargeKW=requiredStorageKWh/(dayHours*chargeEfficiency)
 const required=dayLoadKW*(1+margin)+requiredChargeKW
 return {count:Math.ceil(required/(unitKW*solarFactor)),required,requiredStorageKWh,requiredChargeKW,requiredDischargeKW:nightLoadKW,unitEffectiveKW:unitKW*solarFactor}
}
const key=(n,p)=>JSON.stringify([n,p])
function graph(project){
 const nodes=new Map(project.nodes.map(n=>[n.id,n])), ports=new Map(), parent=new Map()
 for(const n of project.nodes)for(const p of getPorts(n)){
  const k=key(n.id,p.id);ports.set(k,{node:n,port:p});parent.set(k,k)
 }
 const find=k=>{let root=k;while(parent.get(root)!==root)root=parent.get(root);while(k!==root){const next=parent.get(k);parent.set(k,root);k=next}return root}
 for(const c of project.connections){
  const a=find(key(c.from.nodeId,c.from.portId)), b=find(key(c.to.nodeId,c.to.portId))
  if(a!==b)parent.set(by(a,b)<0?b:a,by(a,b)<0?a:b)
 }
 const groups=new Map()
 for(const [k,p] of ports){
  const r=find(k)
  if(!groups.has(r))groups.set(r,{id:r,resource:p.port.resource,ports:[],stores:[]})
  const g=groups.get(r);g.ports.push(p)
  if(['tank','battery'].includes(p.node.type)){
   const n=p.node, s=n.params, q=n.quantity
   const battery=n.type==='battery'
   const cap=value(battery?s.capacityKWh:s.capacityL,q)
   const level=value(battery?s.initialKWh:s.initialL,q)
   const min=battery?value(s.minKWh,q):0
   g.stores.push({id:n.id,capacity:cap,level,min,charge:value(battery?s.maxChargeKW:s.maxChargeRate,q),discharge:value(battery?s.maxDischargeKW:s.maxDischargeRate,q),ce:battery?s.chargeEfficiency:1,de:battery?s.dischargeEfficiency:1,enabled:n.enabled})
  }
 }
 return [...groups.values()].sort((a,b)=>by(a.id,b.id))
}
function rate({node:n,port:p},profile,off,healthFactors=new Map()){
 if(!n.enabled||off.has(n.id)||['battery','tank'].includes(n.type))return {prod:0,cons:0,peak:0}
 const s=n.params,q=n.quantity,u=n.utilization
 let prod=0,cons=0,peak=0
 if(n.type==='source'||n.type==='sink'){
  if(n.type==='source')prod=value(s.ratePerHour,q*u)
  else cons=peak=value(s.ratePerHour,q*u)
 }else if(p.resource==='electricity'){
  if(p.direction==='out'){
   const f=n.type==='solar'?profile.solar:n.type==='wind'?profile.wind:1
   prod=u===0||f===0?0:f===null?null:value(s.productionKW,q*u*f*(healthFactors.get(n.id)??1))
  }else if(p.direction==='in'){
   cons=sum([value(s.activeKW,q*u),value(s.idleKW,q*(1-u))]);peak=value(s.activeKW,q)
  }
 }else if(p.direction==='in')cons=peak=value(s.inputs?.[p.resource],q*u)
 else if(p.direction==='out')prod=value(s.outputs?.[p.resource],q*u)
 return {prod,cons,peak}
}
function levels(g){
 const stores=g.stores.filter(x=>x.enabled)
 return {stores,storage:sum(stores.map(s=>s.level)),capacity:sum(stores.map(s=>s.capacity)),available:sum(stores.map(s=>s.min===null||s.level===null?null:Math.max(0,s.level-s.min))),space:sum(stores.map(s=>s.capacity===null||s.level===null?null:Math.max(0,s.capacity-s.level)))}
}
function aggregate(g,profile,off,healthFactors){
 const flows=g.ports.map(p=>({p,...rate(p,profile,off,healthFactors)}))
 let production=sum(flows.map(f=>f.prod)),consumption=sum(flows.map(f=>f.cons))
 const l=levels(g)
 // Explicit sources offer a maximum flow, not uncontrolled disposal of excess supplies.
 if(production!==null&&consumption!==null&&l.space===0){
  let excess=Math.max(0,production-consumption)
  for(const f of flows.filter(f=>f.p.node.type==='source')){
   const cut=Math.min(excess,f.prod);f.prod-=cut;production-=cut;excess-=cut
  }
 }
 const balance=production===null||consumption===null?null:production-consumption
 const chargeCandidates=l.stores.filter(s=>s.capacity===null||s.level===null||s.level<s.capacity-eps)
 const dischargeCandidates=l.stores.filter(s=>s.min===null||s.level===null||s.level>s.min+eps)
 // Absent flow/efficiency parameters are conditional ideal rates, explicitly warned, not measured.
 const availableCharge=chargeCandidates.reduce((a,s)=>a+(s.charge??Infinity),0)
 const availableDischarge=dischargeCandidates.reduce((a,s)=>a+(s.discharge??Infinity),0)
 const desired=balance===null?null:balance>=0?Math.min(balance,availableCharge):-Math.min(-balance,availableDischarge)
 const unmet=balance===null?null:Math.max(0,-balance+Math.min(0,desired))
 const deliveredAvailable=sum(l.stores.map(s=>s.min===null||s.level===null?null:Math.max(0,s.level-s.min)*(s.de??1)))
 const inputSpace=sum(l.stores.map(s=>s.capacity===null||s.level===null?null:Math.max(0,s.capacity-s.level)/(s.ce??1)))
 return {id:g.id,resource:g.resource,nodeIds:[...new Set(g.ports.map(p=>p.node.id))].sort(by),production,consumption,balance,peakConsumption:sum(flows.map(f=>f.peak)),storage:l.storage,capacity:l.capacity,available:l.available,space:l.space,autonomyHours:balance!==null&&balance<-eps?(unmet>eps?0:deliveredAvailable===null?null:deliveredAvailable/(-balance)):null,fillHours:balance!==null&&balance>eps&&inputSpace!==null?(inputSpace===0?0:desired>eps?inputSpace/desired:null):null,storageRate:desired,unmet,unstored:balance===null?null:Math.max(0,balance-Math.max(0,desired)),flows}
}
function planRates(groups,profile,healthFactors,maintenanceOff=new Set()){
 const off=new Set(maintenanceOff),reasons=[...maintenanceOff].map(nodeId=>({nodeId,reason:'Maintenance stop threshold reached'}))
 let rows
 // Conservative atomic stop: an unavailable essential resource stops its linked machines,
 // and all coproducts stop together. No unverified recirculation or implicit disposal.
 for(let round=0;round<=groups.length+1;round++){
  rows=groups.map(g=>aggregate(g,profile,off,healthFactors))
  const newly=new Map()
  for(const row of rows){
   if(row.balance===null)continue
   if(row.unmet>eps){
    for(const f of row.flows.filter(f=>f.cons>0)){
     // Generic electrical loads retain their unsatisfied demand for reporting.
     if(f.p.node.type==='consumer'||f.p.node.type==='sink')continue
     newly.set(f.p.node.id,'Unmet input: '+row.resource)
    }
   }
   if(row.resource!=='electricity'&&row.unstored>eps){
    for(const f of row.flows.filter(f=>f.prod>0&&f.p.node.type!=='source')){
     newly.set(f.p.node.id,'Blocked output: '+row.resource)
    }
   }
  }
  let changed=false
  for(const [id,reason] of newly)if(!off.has(id)){off.add(id);reasons.push({nodeId:id,reason});changed=true}
  if(!changed)break
 }
 return {rows,off,reasons}
}
function distribute(row,g){
 const result=[]
 let remaining=Math.abs(row.storageRate??0)
 const charge=(row.storageRate??0)>=0
 for(const s of g.stores.filter(s=>s.enabled).sort((a,b)=>by(a.id,b.id))){
  if(remaining<eps||s.level===null||s.capacity===null||s.min===null)continue
  if(charge?s.level>=s.capacity-eps:s.level<=s.min+eps)continue
  const eff=charge?(s.ce??1):(s.de??1)
  const flow=Math.min(remaining,(charge?s.charge:s.discharge)??Infinity)
  const delta=charge?flow*eff:-flow/eff
  const event=delta>0?(s.capacity-s.level)/delta:(s.level-s.min)/(-delta)
  if(!finite(event)||event<=eps)continue
  result.push({store:s,delta,event});remaining-=flow
 }
 return result
}
function profileAt(project,t){
 const dh=project.dayHours,nh=project.nightHours
 if(!pos(dh)||!pos(nh)||dh+nh<=0)return {solar:null,wind:project.windFactor??null,next:Infinity,phase:'unknown'}
 const period=dh+nh, remainder=t%period, local=period-remainder<=eps?0:remainder
 const day=local<dh-eps
 return {solar:day?(project.solarFactor??null):0,wind:project.windFactor??null,next:t+(day?dh-local:period-local),phase:day?'day':'night'}
}
const publicRow=({flows,...row})=>row

function maintenanceFields(n,build){
 const fields={...n.params,...n.maintenance}, provenance={...n.provenance,...n.maintenance?.provenance}
 function current(...keys){
  for(const key of keys)if(Object.hasOwn(fields,key)){
   const p=provenance[key]
   if(p?.status==='unknown'||p?.build&&build&&p.build!==build&&p.status!=='user_override')return null
   return fields[key]??null
  }
  return null
 }
 return {healthPct:current('healthPct','health'),yieldModel:current('yieldModel'),stopPct:current('stopPct'),maxHealthPct:current('maxHealthPct')??100}
}
const usesMaintenance=n=>!!n.maintenance||['healthPct','health','wearMode','wearRate','wearPointsPerHour','yieldModel'].some(k=>n.params[k]!=null)
function initMaintenance(project,warnings){
 if(project.maintenanceEnabled===false)return new Map()
 const records=new Map()
 for(const n of project.nodes.filter(usesMaintenance)){
  const fields=maintenanceFields(n,project.build)
  records.set(n.id,{node:n,healthPct:fields.healthPct,initialHealthPct:fields.healthPct,timeToThresholdHours:null,fields,nominalEnergyKWh:0,actualEnergyKWh:0,unknown:false,status:'unknown'})
 }
 if(records.size)warnings.push('Maintenance electricity uses sampled instantaneous health (dynamic step, nominal 0.25 hours and coarser for large projects); repair expenditure and scheduled repairs are separate scenarios, not automatic network effects')
 return records
}
function healthFactors(records,warnings){
 const factors=new Map()
 for(const [id,r] of records){
  const f=productionAtHealth(1,r.healthPct,r.fields.yieldModel,r.fields.stopPct,r.fields.maxHealthPct)
  if(f===null){if(!warnings.includes(id+': maintenance yield unknown; nominal output shown conditionally'))warnings.push(id+': maintenance yield unknown; nominal output shown conditionally');r.unknown=true}
  else factors.set(id,f)
 }
 return factors
}
function maintenanceStopped(records){
 return new Set([...records].filter(([,r])=>pos(r.healthPct)&&pos(r.fields.stopPct)&&r.healthPct<=r.fields.stopPct).map(([id])=>id))
}
function advanceMaintenance(records,profile,off,step,time,build,warnings){
 for(const [id,r] of records){
  const n=r.node,p=n.params
  const factor=n.type==='solar'?profile.solar:n.type==='wind'?profile.wind:1
  const active=!n.enabled||off.has(id)||n.utilization===0||factor===0?false:factor===null?null:true
  const nominal=pos(p.productionKW)?p.productionKW*n.utilization:null
  // Only an explicit simulated state overlays the current observation, preserving the user's input.
  const simulated={...n,maintenance:{...n.maintenance,healthPct:r.healthPct,provenance:{...n.maintenance?.provenance,healthPct:{status:'estimated',build,source:'planner simulation'}}}}
  const result=evaluateMaintenance(simulated,[{hours:step,active,nominalKW:nominal,weatherFactor:factor}],{build})
  r.healthPct=result.finalHealthPct;r.status=result.status
  if(result.timeToThresholdHours!==null&&r.timeToThresholdHours===null)r.timeToThresholdHours=time+result.timeToThresholdHours
  const add=(a,b)=>a===null||b===null?null:a+b
  r.nominalEnergyKWh=add(r.nominalEnergyKWh,result.nominalEnergyKWh===null?null:result.nominalEnergyKWh*n.quantity)
  r.actualEnergyKWh=add(r.actualEnergyKWh,result.actualEnergyKWh===null?null:result.actualEnergyKWh*n.quantity)
  for(const w of result.warnings)if(!warnings.includes(id+': maintenance '+w))warnings.push(id+': maintenance '+w)
 }
}

export function calculatePlan(project){
 const v=validateProject(project)
 if(!v.valid)return {...v,networks:[],series:[],nextStopHours:null,stops:[]}
 const groups=graph(project), warnings=[...v.warnings]
 const horizon=pos(project.hours)?project.hours:0
 for(const n of project.nodes){
  if(!n.enabled)continue
  if(Object.values(n.provenance??{}).some(p=>p?.status==='estimated'))warnings.push(n.id+': estimated candidate values, not verified in-game')
  if(n.type==='tank'&&['maxChargeRate','maxDischargeRate'].some(k=>n.params[k]==null))warnings.push(n.id+': unknown storage flow limits; simulation conditionally assumes unrestricted transfer')
  if(n.type==='battery'&&['maxChargeKW','maxDischargeKW','chargeEfficiency','dischargeEfficiency'].some(k=>n.params[k]==null))warnings.push(n.id+': unknown battery limits/efficiency; simulation conditionally assumes ideal transfer')
 }
 const maintenance=initMaintenance(project,warnings)
 const initial=groups.map(g=>aggregate(g,profileAt(project,0),maintenanceStopped(maintenance),healthFactors(maintenance,warnings)))
 for(const g of initial){
  if(g.balance===null||g.storage===null||g.capacity===null||g.available===null||g.space===null)warnings.push(g.resource+' '+g.id+': unknown rates or storage; results conditional')
  if(g.nodeIds.length===1)warnings.push(g.resource+' '+g.id+': disconnected port/network')
 }
 const series=[],stops=[],seenStops=new Set(),restarts=[]
 const sampleLimit=Math.max(2,Math.min(1500,Math.floor(150000/Math.max(1,groups.length))))
 const sampleEvery=Math.max(1,horizon/(sampleLimit-1))
 const maintenanceStep=maintenance.size?Math.max(.25,horizon*maintenance.size/100000):Infinity
 if(maintenanceStep>.25&&maintenance.size)warnings.push('Maintenance profile uses coarser intervals to bound simulation cost')
 let nextSample=0,previousOff=new Set(),t=0,nextStopHours=null,loops=0
 while(t<=horizon+eps&&loops++<40000){
  const profile=profileAt(project,t)
  const plan=planRates(groups,profile,healthFactors(maintenance,warnings),maintenanceStopped(maintenance))
  for(const stop of plan.reasons){
   const tag=stop.nodeId+'|'+stop.reason
   if(!seenStops.has(tag)){stops.push({hour:t,...stop});seenStops.add(tag)}
  }
  for(const row of plan.rows)if(row.unmet>eps){
   const tag=row.id+'|unmet'
   if(!seenStops.has(tag)){stops.push({hour:t,networkId:row.id,reason:'Unmet demand: '+row.resource});seenStops.add(tag)}
  }
  const firstStop=stops.length>0&&nextStopHours===null
  if(firstStop)nextStopHours=t
  for(const id of previousOff)if(!plan.off.has(id)&&restarts.length<10000)restarts.push({hour:t,nodeId:id})
  previousOff=plan.off
  if(t>=nextSample-eps||t>=horizon-eps||firstStop&&series.length<sampleLimit){
   series.push({hour:t,phase:profile.phase,networks:plan.rows.map(publicRow)})
   if(t>=nextSample-eps)nextSample=t+sampleEvery
  }
  if(t>=horizon-eps)break
  const transfers=plan.rows.flatMap((row,i)=>distribute(row,groups[i]))
  const step=Math.min(horizon-t,profile.next-t,Math.max(eps,nextSample-t),maintenanceStep,...transfers.map(x=>x.event))
  if(!finite(step)||step<=eps){warnings.push('Simulation stalled at a boundary');break}
  for(const {store,delta} of transfers)store.level=Math.max(store.min,Math.min(store.capacity,store.level+delta*step))
  if(maintenance.size)advanceMaintenance(maintenance,profile,plan.off,step,t,project.build,warnings)
  t+=step
  if(horizon-t<=eps)t=horizon
 }
 if(loops>=40000)warnings.push('Simulation step limit reached; horizon incomplete')
 const last=series.at(-1)
 return {valid:true,errors:[],warnings:[...new Set(warnings)],networks:initial.map(publicRow),nextStopHours,series,stops,restarts,finalNetworks:last?.networks??[],complete:!!last&&last.hour>=horizon-eps,conditional:warnings.length>0,maintenance:[...maintenance].map(([nodeId,{node,fields,...r}])=>({nodeId,...r}))}
}
