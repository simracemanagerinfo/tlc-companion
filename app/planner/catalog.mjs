// Manual catalog only. Candidate values from spec are estimates, not measurements.
const unknown = {status:'unknown',source:null,build:null,date:null,method:null}
const candidate = {status:'estimated',source:'docs/ENERGY_PRODUCTION_PLANNER.md',build:'Update 8 (unverified)',date:'2026-12-27',method:'candidate in product specification, not measured'}
const port = (id,resource,direction)=>({id,resource,direction})
const pIn=()=>port('power-in','electricity','in')
const pOut=()=>port('power-out','electricity','out')
const common={health:null,wearRate:null,maintenanceThreshold:null}
const make=(type,label,labelIt,category,params,ports,candidates=[])=>{
 const fields={...common,...params}
 const provenance=Object.fromEntries(Object.keys(fields).map(k=>[k,{...unknown}]))
 for(const k of candidates)provenance[k]={...candidate}
 return {type,label,labelIt,category,params:fields,ports,provenance}
}
export const CATALOG = [
 make('solar','Solar panel','Pannello solare','production',{productionKW:null},[pOut()]),
 make('wind','Wind turbine','Turbina eolica','production',{productionKW:null},[pOut()]),
 make('battery','Battery','Batteria','storage',{capacityKWh:null,initialKWh:null,minKWh:null,maxChargeKW:null,maxDischargeKW:null,chargeEfficiency:null,dischargeEfficiency:null},[port('power','electricity','both')]),
 make('generator','Fuel generator','Generatore','production',{productionKW:30,inputs:{gasoline:6000},outputs:{}},[pOut(),port('gasoline-in','gasoline','in')],['productionKW','inputs']),
 make('distillation','Distillation tower','Torre di distillazione','production',{activeKW:60,idleKW:null,inputs:{oil:20000},outputs:{diesel:10000,gasoline:3600,plastic:null}},[pIn(),port('oil-in','oil','in'),port('diesel-out','diesel','out'),port('gasoline-out','gasoline','out'),port('plastic-out','plastic','out')],['activeKW','inputs','outputs']),
 make('tank','Resource storage','Serbatoio','storage',{resource:'diesel',capacityL:null,initialL:null,maxChargeRate:null,maxDischargeRate:null},[port('resource','diesel','both')]),
 make('consumer','Generic load','Consumatore generico','consumption',{activeKW:null,idleKW:null,inputs:{},outputs:{}},[pIn()]),
 make('source','Explicit source','Sorgente esplicita','production',{resource:'oil',ratePerHour:null},[port('resource','oil','out')]),
 make('sink','Explicit sink','Destinazione esplicita','consumption',{resource:'oil',ratePerHour:null},[port('resource','oil','in')])
]
export const catalogByType=Object.fromEntries(CATALOG.map(item=>[item.type,item]))
export function createNode(type,id,x=0,y=0){
 const item=catalogByType[type]
 if(!item)throw new Error('Unknown catalog type: '+type)
 return {id,type,label:item.label,x,y,rotation:0,quantity:1,enabled:true,utilization:1,params:JSON.parse(JSON.stringify(item.params)),provenance:JSON.parse(JSON.stringify(item.provenance))}
}
export function getPorts(node){
 const entry=catalogByType[node.type]
 if(!entry)return []
 const params=node.params??{}
 if(['tank','source','sink'].includes(node.type))return [port('resource',params.resource??null,entry.ports[0].direction)]
 const ports=entry.ports.map(p=>({...p}))
 for(const [key,direction] of [['inputs','in'],['outputs','out']]){
  for(const resource of Object.keys(params[key]??{})){
   if(resource==='electricity')continue
   if(!ports.some(p=>p.resource===resource&&p.direction===direction))ports.push(port(resource+'-'+direction,resource,direction))
  }
 }
 return ports
}
