import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateMaintenance,maintenanceStatus,productionAtHealth,compareMaintenanceScenarios} from '../planner/maintenance.mjs';

// ALL rates, health, thresholds and quantities in this file are synthetic fixtures.
const machine = {
  healthPct:100,thresholdPct:80,criticalPct:30,wearMode:'active',
  wearPointsPerHour:2,yieldModel:'linear',productionKW:10
};
const interval=(hours,active=true,extra={})=>({hours,active,nominalKW:10,weatherFactor:1,...extra});
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);

test('linear wear takes 10 ACTIVE hours to reach threshold',()=>{
  let r=evaluateMaintenance(machine,[interval(10)]);
  assert.equal(r.timeToThresholdHours,10);
  assert.equal(r.finalHealthPct,80);
  assert.equal(r.status,'repair');
  r=evaluateMaintenance(machine,[interval(5),interval(5,false)]);
  assert.equal(r.finalHealthPct,90);
  assert.equal(r.timeToThresholdHours,null);
  assert.equal(r.thresholdState,'not-reached-within-horizon');
  assert.equal(r.status,'normal');
  assert.equal(r.nominalEnergyKWh,50);
  near(r.actualEnergyKWh,47.5);
});

test('explicit health model required; weather multiplier distinct from wear',()=>{
  assert.equal(productionAtHealth(10,50,'linear'),5);
  assert.equal(productionAtHealth(10,50,'unknown'),null);
  const a=evaluateMaintenance({...machine,healthPct:50,wearPointsPerHour:0},[interval(2)]);
  assert.equal(a.nominalEnergyKWh,20);
  assert.equal(a.actualEnergyKWh,10);
  const b=evaluateMaintenance({...machine,healthPct:50,yieldModel:'unknown'},[interval(2)]);
  assert.equal(b.nominalEnergyKWh,20);
  assert.equal(b.actualEnergyKWh,null);
  const c=evaluateMaintenance(machine,[interval(5,true,{weatherFactor:0.5,wearFactor:2})]);
  assert.equal(c.finalHealthPct,80);
  assert.equal(c.nominalEnergyKWh,25);
  near(c.actualEnergyKWh,22.5);
});

test('elapsed wear differs explicitly from active; known stop prevents active wear',()=>{
  const a=evaluateMaintenance({...machine,wearMode:'elapsed'},[interval(5,false)]);
  assert.equal(a.finalHealthPct,90);
  const b=evaluateMaintenance({...machine,healthPct:50,stopPct:40},[interval(10)]);
  assert.equal(b.finalHealthPct,40);
  near(b.actualEnergyKWh,22.5);
  assert.equal(b.segments.at(-1).state,'stopped');
  const c=evaluateMaintenance({...machine,healthPct:3,thresholdPct:1},[interval(10)]);
  assert.equal(c.finalHealthPct,0);
  assert.ok(c.actualEnergyKWh>0);
  assert.equal(c.segments.at(-1).state,'operating'); // no undocumented stop inferred
});

const repairMachine={...machine,repairToPct:100,costs:{materials:{iron:2,copper:1},energyKWh:0.5,durationHours:0}};
const budget={materials:{iron:8,copper:4},energyKWh:2,durationHours:0};
test('four threshold repairs: aggregate material costs, known sufficient budget',()=>{
  const r=evaluateMaintenance(repairMachine,[interval(41)],{planRepairs:true,budget});
  assert.equal(r.repairCount,4);
  assert.equal(r.plannedRepairCount,4);
  assert.deepEqual(r.requiredCosts.materials,{iron:8,copper:4});
  assert.deepEqual(r.repairCosts.materials,{iron:8,copper:4});
  assert.equal(r.repairCosts.energyKWh,2);
  assert.equal(r.costStatus,'sufficient');
  assert.equal(r.finalHealthPct,98);
  assert.deepEqual(r.interventions.map(i=>i.atHour),[10,20,30,40]);
  assert.equal(budget.materials.iron,8); // pure module does not mutate inputs
});

test('insufficient budget is flagged, not treated as an actual repair',()=>{
  const r=evaluateMaintenance(repairMachine,[interval(41)],{planRepairs:true,budget:{...budget,materials:{iron:5,copper:4}}});
  assert.equal(r.repairCount,2);
  assert.equal(r.plannedRepairCount,4);
  assert.deepEqual(r.requiredCosts.materials,{iron:8,copper:4});
  assert.deepEqual(r.repairCosts.materials,{iron:4,copper:2});
  assert.equal(r.costStatus,'budget-insufficient');
  assert.equal(r.interventions.at(-1).reason,'budget-insufficient');
});

test('unknown costs keep forecast partial and do not spend a fictitious zero',()=>{
  const r=evaluateMaintenance({...repairMachine,costs:{materials:{iron:2,copper:null},energyKWh:null,durationHours:0}},[interval(41)],{planRepairs:true,budget});
  assert.equal(r.repairCount,0);
  assert.equal(r.plannedRepairCount,4);
  assert.equal(r.requiredCosts.materials.iron,8);
  assert.equal(r.requiredCosts.materials.copper,null);
  assert.equal(r.requiredCosts.energyKWh,null);
  assert.equal(r.costStatus,'cost-unknown');
  assert.equal(r.interventions[0].reason,'cost-unknown');
});

test('repair downtime excludes production and spans profile intervals',()=>{
  const m={...repairMachine,costs:{...repairMachine.costs,durationHours:2}};
  const r=evaluateMaintenance(m,[interval(11),interval(2)],{planRepairs:true,budget:{...budget,durationHours:2}});
  assert.equal(r.repairCount,1);
  assert.equal(r.repairCosts.durationHours,2);
  assert.equal(r.finalHealthPct,98);
  assert.equal(r.segments.filter(s=>s.state==='repairing').length,2);
  near(r.actualEnergyKWh,99.9);
});

test('unknown wear, unknown/zero health and changed build remain distinct',()=>{
  const a=evaluateMaintenance({...machine,wearPointsPerHour:null},[interval(1)]);
  assert.equal(a.finalHealthPct,null);
  assert.equal(a.actualEnergyKWh,null);
  assert.equal(a.nominalEnergyKWh,10);
  assert.equal(a.thresholdState,'unknown');
  assert.equal(maintenanceStatus(0,80,30),'critical');
  assert.equal(maintenanceStatus(null,80,30),'unknown');
  const b=evaluateMaintenance({...machine,provenance:{wearPointsPerHour:{status:'verified',build:'old'}}},[interval(1)],{build:'new'});
  assert.equal(b.finalHealthPct,null);
  assert.ok(b.warnings.includes('build-mismatch:wearPointsPerHour'));
  const c=evaluateMaintenance({...machine,wearMode:null},[interval(1)]);
  assert.equal(c.finalHealthPct,null);
  const d=evaluateMaintenance({...machine,healthPct:null},[interval(1)]);
  assert.equal(d.actualEnergyKWh,null);
});

test('nested params aliases and explicit configuration coexist; input validation',()=>{
  const node={params:{health:100,maintenanceThreshold:80,wearRate:2,wearMode:'active',yieldModel:'linear',productionKW:10}};
  const r=evaluateMaintenance(node,[{hours:2,active:true}]);
  assert.equal(r.finalHealthPct,96);
  assert.equal(r.actualEnergyKWh,19.6);
  assert.equal(evaluateMaintenance(node,[{hours:-2,active:true}]).horizonHours,null);
  assert.equal(evaluateMaintenance({...node,params:{...node.params,health:-1}},[interval(2)]).finalHealthPct,null);
  assert.equal(evaluateMaintenance({...machine,wearMode:'active',wearPointsPerHour:0},[interval(2,true,{weatherFactor:0})]).actualEnergyKWh,0);
});

test('no automatic repair, offline/catch-up or unlimited budget assumption',()=>{
  const r=evaluateMaintenance(repairMachine,[interval(41)],{budget});
  assert.equal(r.repairCount,0);
  assert.equal(r.finalHealthPct,18);
  assert.equal(evaluateMaintenance(repairMachine,[interval(11)],{planRepairs:true}).repairCount,0);
  assert.equal(evaluateMaintenance({...machine,lastSeenAt:'old'},[]).finalHealthPct,100);
});

test('comparison reports different profiles and only electrical metrics supplied by engine',()=>{
  const solar={...machine,wearPointsPerHour:null,yieldModel:'unknown'};
  const r=compareMaintenanceScenarios([
    {id:'solar',machines:[{machine:solar,profile:[interval(12),interval(12,false)],quantity:2}],electrical:{storageKWh:20}},
    {id:'wind',machines:[{machine:repairMachine,profile:[interval(12,true,{weatherFactor:0.5}),interval(12,true,{weatherFactor:1})],options:{planRepairs:true,budget},quantity:1}],electrical:{deficitKWh:3,usefulEnergyKWh:100,autonomyHours:5,storageKWh:10}}
  ]);
  assert.equal(r[0].nominalEnergyKWh,240);
  assert.equal(r[0].actualEnergyKWh,null);
  assert.equal(r[0].storageKWh,20);
  assert.equal(r[0].deficitKWh,null);
  assert.equal(r[1].nominalEnergyKWh,180);
  assert.equal(r[1].repairCount,2);
  assert.deepEqual(r[1].requiredCosts.materials,{iron:4,copper:2});
  assert.equal(r[1].deficitKWh,3);
  assert.equal(r[1].ranking,null);
});
