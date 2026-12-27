import test from 'node:test'
import assert from 'node:assert/strict'
import {createNode,getPorts} from '../planner/catalog.mjs'
import {calculatePlan,checkConnection,sizeBatteries,sizeGenerators,sizeStorage,sizeSolarDaily} from '../planner/engine.mjs'
const n=(type,id,params={},quantity=1)=>({...createNode(type,id),quantity,params:{...createNode(type,id).params,...params}})
const e=(id,nodeId,portId,toId,toPortId)=>({id,from:{nodeId,portId},to:{nodeId:toId,portId:toPortId}})
const p=(nodes,connections,hours=24,rest={})=>({schemaVersion:1,id:'fixture',name:'Synthetic fixture',hours,margin:.2,dayHours:12,nightHours:12,windFactor:1,solarFactor:1,nodes,connections,...rest})
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-5, x+' != '+y)
const res=(result,r,final=false)=>(final?result.finalNetworks:result.networks).find(x=>x.resource===r)
test('candidate tower blocks all production at gasoline storage full; storage is conserved',()=>{
 const nodes=[n('distillation','tower'),n('source','oil',{resource:'oil',ratePerHour:20000}),n('source','electric',{resource:'electricity',ratePerHour:60}),n('tank','diesel',{resource:'diesel',capacityL:22000,initialL:0},3),n('tank','gas',{resource:'gasoline',capacityL:22000,initialL:0})]
 const links=[e('a','oil','resource','tower','oil-in'),e('b','electric','resource','tower','power-in'),e('c','tower','diesel-out','diesel','resource'),e('d','tower','gasoline-out','gas','resource')]
 const r=calculatePlan(p(nodes,links))
 assert.equal(r.valid,true);assert.equal(r.complete,true)
 near(r.nextStopHours,22000/3600)
 near(res(r,'diesel',true).storage,22000/3600*10000);near(res(r,'gasoline',true).storage,22000)
 assert.ok(r.stops.some(s=>s.reason==='Blocked output: gasoline'))
 assert.ok(r.warnings.some(w=>w.includes('plastic')&&w.includes('unknown')))
 assert.ok(r.warnings.some(w=>w.includes('estimated candidate')))
 near(res(r,'diesel').fillHours,6.6)
 assert.equal(66000/10000*20000,132000)
 assert.equal(66000/10000*3600-22000,1760)
})
test('generator consumes fuel, switches off when dry and uses nothing when disabled',()=>{
 const gen=n('generator','generator'), tank=n('tank','tank',{resource:'gasoline',capacityL:22000,initialL:22000})
 const links=[e('a','tank','resource','generator','gasoline-in')]
 for(const count of [1,2]){
  const r=calculatePlan(p([{...gen,quantity:count},tank],links,6))
  near(r.nextStopHours,22000/(6000*count));near(res(r,'gasoline',true).storage,0)
 }
 const r=calculatePlan(p([{...gen,enabled:false},tank],links,6))
 assert.equal(r.nextStopHours,null);assert.equal(res(r,'gasoline',true).storage,22000)
})
test('sizing checks energy and discharge power separately',()=>{
 assert.equal(sizeBatteries({loadKW:10,hours:6,margin:.2,usableKWh:20,maxDischargeKW:10}).count,4)
 assert.equal(sizeBatteries({loadKW:10,hours:6,margin:.2,usableKWh:20,maxDischargeKW:2}).count,5)
 assert.equal(sizeBatteries({loadKW:10,hours:6,usableKWh:20,maxDischargeKW:0}).count,null)
 assert.equal(sizeBatteries({loadKW:10,hours:null,usableKWh:20}).count,null)
 assert.equal(sizeGenerators({loadKW:10,unitKW:4,factor:.5,margin:.2}).count,6)
 assert.equal(sizeStorage({ratePerHour:3600,hours:6.6,capacity:22000}).count,2)
})
test('day/night profile catches depletion even when daytime peak is high',()=>{
 const nodes=[n('solar','solar',{productionKW:20}),n('consumer','load',{activeKW:10,idleKW:0}),n('battery','battery',{capacityKWh:20,initialKWh:0,minKWh:0,maxDischargeKW:10,maxChargeKW:10,chargeEfficiency:1,dischargeEfficiency:1})]
 const links=[e('a','solar','power-out','battery','power'),e('b','battery','power','load','power-in')]
 const r=calculatePlan(p(nodes,links))
 near(r.nextStopHours,14)
 const night=r.series.find(s=>s.hour===12)
 assert.equal(night.phase,'night');near(night.networks[0].production,0);near(night.networks[0].storage,20)
 assert.equal(r.series.at(-1).hour,24)
})
test('network isolation, unknown values and invalid connections',()=>{
 const nodes=[n('solar','solar',{productionKW:20}),n('consumer','load',{activeKW:10,idleKW:0}),n('tank','oil',{resource:'oil'}),n('generator','gas')]
 const r=calculatePlan(p(nodes,[],1))
 assert.ok(r.networks.filter(x=>x.resource==='electricity').every(x=>x.nodeIds.length===1))
 assert.ok(r.warnings.some(x=>x.includes('unknown')))
 assert.equal(res(r,'oil').capacity,null)
 assert.equal(checkConnection(p(nodes,[]),e('invalid','oil','resource','gas','gasoline-in')).valid,false)
 assert.equal(calculatePlan(p(nodes,[e('invalid','oil','resource','gas','gasoline-in')])).valid,false)
 const bad={...nodes[0],params:{productionKW:-1}}
 assert.equal(calculatePlan(p([bad],[])).valid,false)
 assert.equal(calculatePlan(p([{...bad,params:{productionKW:Infinity}}],[])).valid,false)
 assert.equal(getPorts(nodes[2])[0].resource,'oil')
})
test('flow conservation, idle load and separate power limit warnings',()=>{
 const load={...n('consumer','load',{activeKW:10,idleKW:2}),utilization:.5}
 const battery=n('battery','bat',{capacityKWh:50,minKWh:10,initialKWh:30,maxChargeKW:10,maxDischargeKW:4,chargeEfficiency:1,dischargeEfficiency:.8})
 const r=calculatePlan(p([load,battery],[e('a','bat','power','load','power-in')],2))
 const net=res(r,'electricity')
 assert.equal(net.consumption,6);assert.equal(net.peakConsumption,10);assert.equal(net.unmet,2)
 near(res(r,'electricity',true).storage,20)
 assert.equal(r.nextStopHours,0)
})
test('invalid build verification is explicit and plan deterministic after serialization',()=>{
 const solar=n('solar','solar',{productionKW:8})
 solar.provenance.productionKW={status:'verified',build:'old'}
 const project=p([solar],[],2,{build:'new'})
 const r=calculatePlan(project)
 assert.ok(r.warnings.some(x=>x.includes('another build')))
 assert.deepEqual(r,calculatePlan(JSON.parse(JSON.stringify(project))))
})


test('storage initial volume is per unit; daily solar includes night recharge',()=>{
 assert.equal(sizeStorage({ratePerHour:10,hours:4,capacity:20,initial:10}).count,4)
 assert.equal(sizeStorage({ratePerHour:10,hours:4,capacity:20,initial:20}).count,null)
 const daily=sizeSolarDaily({dayLoadKW:10,nightLoadKW:10,dayHours:12,nightHours:12,unitKW:5,solarFactor:.5})
 assert.equal(daily.count,8);assert.equal(daily.requiredStorageKWh,120);assert.equal(daily.requiredChargeKW,10)
})
test('explicit linear maintenance yield feeds the power balance; unknown model stays nominal',()=>{
 const wind={...n('wind','wind',{productionKW:10}),maintenance:{healthPct:50,yieldModel:'linear',thresholdPct:40,wearMode:'active',wearPointsPerHour:0}}
 const load=n('consumer','load',{activeKW:10,idleKW:0})
 const bat=n('battery','battery',{capacityKWh:10,initialKWh:10,minKWh:0,maxDischargeKW:10,maxChargeKW:10,chargeEfficiency:1,dischargeEfficiency:1})
 const links=[e('a','wind','power-out','battery','power'),e('b','battery','power','load','power-in')]
 const project=p([wind,load,bat],links,3)
 const r=calculatePlan(project)
 const net=res(r,'electricity')
 assert.equal(net.production,5);assert.equal(net.balance,-5);assert.equal(net.autonomyHours,2);near(r.nextStopHours,2)
 assert.equal(r.maintenance[0].finalHealthPct??r.maintenance[0].healthPct,50)
 const unknown=calculatePlan({...project,nodes:[{...wind,maintenance:{...wind.maintenance,yieldModel:'unknown'}},load,bat]})
 assert.equal(res(unknown,'electricity').production,10)
 assert.ok(unknown.warnings.some(w=>w.includes('maintenance yield unknown')))
 const excluded=calculatePlan({...project,maintenanceEnabled:false})
 assert.equal(res(excluded,'electricity').production,10)
})
test('explicit wear threshold prediction and stop use operational profile',()=>{
 const wind={...n('wind','wind',{productionKW:10}),maintenance:{healthPct:100,yieldModel:'linear',thresholdPct:80,stopPct:80,wearMode:'active',wearPointsPerHour:2}}
 const r=calculatePlan(p([wind],[],12))
 near(r.maintenance[0].timeToThresholdHours,10)
 near(r.maintenance[0].healthPct,80)
 assert.ok(r.stops.some(s=>s.reason==='Maintenance stop threshold reached'&&s.hour===10))
 assert.equal(res(r,'electricity',true).production,0)
})
test('large horizon gives bounded sampled series; invalid oversize rejected',()=>{
 const nodes=Array.from({length:110},(_,i)=>n('consumer','n'+i,{activeKW:10,idleKW:0}))
 const r=calculatePlan(p(nodes,[],8760))
 assert.equal(r.complete,true)
 assert.ok(r.series.length<=1500);assert.equal(r.series.at(-1).hour,8760);assert.equal(r.nextStopHours,0)
 assert.equal(calculatePlan(p(Array.from({length:251},(_,i)=>n('solar','s'+i)),[])).valid,false)
})

test('autonomy uses deliverable battery energy and immediate overload has zero full-service autonomy',()=>{
 const nodes=[n('consumer','load',{activeKW:10,idleKW:0}),n('battery','battery',{capacityKWh:20,initialKWh:20,minKWh:0,maxDischargeKW:10,maxChargeKW:10,chargeEfficiency:1,dischargeEfficiency:.5})]
 const links=[e('a','battery','power','load','power-in')]
 const r=calculatePlan(p(nodes,links,3))
 near(res(r,'electricity').autonomyHours,1)
 near(r.nextStopHours,1)
 const limited=calculatePlan(p([nodes[0],{...nodes[1],params:{...nodes[1].params,maxDischargeKW:5}}],links,3))
 assert.equal(res(limited,'electricity').autonomyHours,0)
})
test('unbounded numeric quantities rejected rather than returning Infinity or fake results',()=>{
 const load=n('consumer','load',{activeKW:1e300,idleKW:0})
 assert.equal(calculatePlan(p([load],[],1)).valid,false)
 assert.equal(sizeBatteries({loadKW:1e300,hours:1,usableKWh:1}).count,null)
})
