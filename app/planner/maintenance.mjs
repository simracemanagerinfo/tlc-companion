// Manual, per-physical-instance maintenance model. All durations are real hours;
// wear is POINTS of displayed health per hour, not a percent of remaining health.
// No built-in game rates or assumptions about offline/catch-up simulation.
const EPS = 1e-9;
const number = (v, min = 0, max = Infinity) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null;
const add = (a, b) => a === null || b === null ? null : a + b;
const multiply = (a, b) => a === 0 || b === 0 ? 0 : a === null || b === null ? null : a * b;
const sum = values => values.reduce(add, 0);
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj ?? {}, key);
const first = (obj, ...keys) => {
  for (const key of keys) if (own(obj, key)) return obj[key];
  return null;
};
const rounded = n => n === null ? null : Math.abs(n) < EPS ? 0 : n;

export function maintenanceStatus(healthPct, thresholdPct, criticalPct = null) {
  const h = number(healthPct, 0, 100), t = number(thresholdPct, 0, 100), c = number(criticalPct, 0, 100);
  if (h === null) return 'unknown';
  if (c !== null && h <= c + EPS) return 'critical';
  if (t === null) return 'unknown';
  return h <= t + EPS ? 'repair' : 'normal';
}

/** kW after weather adjustment, for a single instant. No model = no inferred yield. */
export function productionAtHealth(nominalKW, healthPct, yieldModel, stopPct = null, maxHealthPct = 100) {
  const power = number(nominalKW), h = number(healthPct, 0, 100), stop = number(stopPct, 0, 100);
  const max = number(maxHealthPct, EPS, 100);
  if (power === 0 || (stop !== null && h !== null && h <= stop)) return 0;
  if (power === null || (stop !== null && h === null)) return null;
  if (yieldModel === 'nominal') return power;
  if (yieldModel === 'linear' && h !== null && max !== null && h <= max) return power * h / max;
  return null;
}

function readConfig(machine, options, warnings) {
  const fields = {...machine, ...machine?.params, ...machine?.maintenance};
  const provenance = {...machine?.provenance, ...machine?.maintenance?.provenance};
  const build = options.build ?? machine?.build ?? null;
  function value(...keys) {
    for (const key of keys) {
      if (!own(fields, key)) continue;
      const p = provenance[key];
      if (p?.status === 'unknown') return null;
      if (build !== null && p?.build && build !== p.build && p.status !== 'user_override') {
        warnings.add('build-mismatch:' + key);
        return null;
      }
      return fields[key];
    }
    return null;
  }
  const maxRaw = first(fields, 'maxHealthPct');
  const max = maxRaw === null && !own(fields, 'maxHealthPct') ? 100 : number(value('maxHealthPct'), EPS, 100);
  const bounded = (...keys) => {
    const n = value(...keys);
    const v = max === null ? null : number(n, 0, max);
    if (n !== null && v === null) warnings.add('invalid:' + keys[0]);
    return v;
  };
  const rateRaw = value('wearPointsPerHour', 'wearRate');
  const mode = value('wearMode');
  const rate = number(rateRaw);
  if (rate === null || !['active', 'elapsed'].includes(mode)) warnings.add('wear-model-unknown');
  const wearModel = value('wearModel');
  const yieldModel = value('yieldModel');
  if (!['nominal','linear'].includes(yieldModel)) warnings.add('yield-model-unknown');
  if (wearModel !== null && wearModel !== 'linear') warnings.add('wear-model-unsupported');
  const threshold = bounded('thresholdPct','maintenanceThreshold');
  const critical = bounded('criticalPct'), stop = bounded('stopPct');
  const target = bounded('repairToPct');
  const health = bounded('healthPct','health');
  if (health===null) warnings.add('health-unknown');
  if (threshold===null) warnings.add('maintenance-threshold-unknown');
  if (threshold !== null && critical !== null && critical > threshold) warnings.add('critical-above-maintenance-threshold');
  if (threshold !== null && stop !== null && stop > threshold) warnings.add('stop-above-maintenance-threshold');
  return {
    health, max, threshold, critical, stop, target,
    rate: (wearModel === null || wearModel === 'linear') && ['active','elapsed'].includes(mode) ? rate : null,
    mode, yieldModel, costs: readCosts(value('costs')), build, provenance
  };
}

function readCosts(raw) {
  const materials = raw?.materials && typeof raw.materials === 'object' && !Array.isArray(raw.materials)
    ? Object.fromEntries(Object.entries(raw.materials).map(([k,v]) => [k,number(v)])) : null;
  return {materials, energyKWh:number(raw?.energyKWh), durationHours:number(raw?.durationHours)};
}

function totalCosts(costs, count) {
  // 0 actual interventions is a known zero spend, unlike missing cost per intervention.
  if (count === 0) return {materials:{},energyKWh:0,durationHours:0};
  return {
    materials: costs.materials === null ? null : Object.fromEntries(Object.entries(costs.materials).map(([k,v]) => [k,multiply(v,count)])),
    energyKWh:multiply(costs.energyKWh,count),
    durationHours:multiply(costs.durationHours,count)
  };
}

function afford(costs, budget) {
  if (costs.materials === null || Object.values(costs.materials).some(v => v === null) ||
      costs.energyKWh === null || costs.durationHours === null) return 'cost-unknown';
  const checks = [
    ...Object.entries(costs.materials).map(([k,v])=>[v,number(budget?.materials?.[k])]),
    [costs.energyKWh,number(budget?.energyKWh)],[costs.durationHours,number(budget?.durationHours)]
  ];
  if (checks.some(([needed,available])=>needed > 0 && available !== null && needed > available + EPS)) return 'budget-insufficient';
  if (checks.some(([needed,available])=>needed > 0 && available === null)) return 'budget-unknown';
  return null;
}

function subtractBudget(costs, budget) {
  for (const [k,v] of Object.entries(costs.materials)) if(v>0) budget.materials[k]-=v;
  if(costs.energyKWh>0) budget.energyKWh-=costs.energyKWh;
  if(costs.durationHours>0) budget.durationHours-=costs.durationHours;
}

function parseProfile(profile, nominal, warnings) {
  if (!Array.isArray(profile)) { warnings.add('invalid-profile'); return null; }
  const intervals = [];
  for (const p of profile) {
    const hours = number(p?.hours);
    if (hours === null) { warnings.add('invalid-interval-duration'); return null; }
    if (!hours) continue;
    const active = typeof p.active === 'boolean' ? p.active : null;
    const kw = own(p,'nominalKW') ? number(p.nominalKW) : number(nominal);
    const weather = own(p,'weatherFactor') ? number(p.weatherFactor) : 1;
    const wearFactor = own(p,'wearFactor') ? number(p.wearFactor) : 1;
    if (active === null) warnings.add('operation-state-unknown');
    if (wearFactor === null) warnings.add('wear-weather-factor-unknown');
    if (weather === null) warnings.add('production-weather-factor-unknown');
    intervals.push({hours, active, power:active === false || kw===0 || weather===0 ? 0 : active === null ? null : multiply(kw,weather), wearFactor});
  }
  return intervals;
}

function run(cfg, intervals, options, warnings, forecast = false) {
  let health = cfg.health, time = 0, nominalEnergy = 0, energy = 0;
  let timeToThresholdHours = health !== null && cfg.threshold !== null && health <= cfg.threshold + EPS ? 0 : null;
  let thresholdUnknown = health === null || cfg.threshold === null;
  let repairCount = 0, repairLeft = 0, pendingTarget = null, blocked = false;
  const interventions = [], segments = [];
  const budget = {...options.budget, materials:{...options.budget?.materials}};
  const horizon = sum(intervals.map(i=>i.hours));
  if (!Number.isFinite(horizon)) { warnings.add('invalid-horizon'); return null; }
  // An analytical threshold split prevents arbitrary timestep-dependent repair counts.
  const limit = 100000;
  let iterations = 0;
  for (const interval of intervals) {
    let remaining = interval.hours;
    while (remaining > EPS) {
      if (++iterations > limit) { warnings.add('simulation-limit'); return null; }
      const initialHealth = health, initialTime = time;
      if (repairLeft > EPS) {
        const step = Math.min(remaining,repairLeft);
        const e = multiply(interval.power,step);
        nominalEnergy = add(nominalEnergy,e);
        segments.push({startHour:time,hours:step,initialHealthPct:health,finalHealthPct:repairLeft-step<=EPS?pendingTarget:health,nominalEnergyKWh:e,actualEnergyKWh:0,state:'repairing'});
        remaining-=step; time+=step; repairLeft-=step;
        if (repairLeft <= EPS) { health=pendingTarget; pendingTarget=null; repairLeft=0; }
        continue;
      }
      if (options.planRepairs === true && !blocked && health !== null && cfg.threshold !== null &&
          health <= cfg.threshold + EPS && time < horizon - EPS) {
        let reason = null;
        if (cfg.target === null || cfg.target <= cfg.threshold + EPS || (cfg.stop !== null && cfg.target <= cfg.stop + EPS)) reason='repair-target-unknown-or-invalid';
        else if (cfg.costs.durationHours === null) reason='repair-duration-unknown';
        else if (cfg.costs.durationHours > horizon-time + EPS) reason='repair-exceeds-horizon';
        else if (!forecast) reason=afford(cfg.costs,budget);
        interventions.push({atHour:time,healthPct:health,targetPct:cfg.target,status:reason?'blocked':'planned',reason,costs:cfg.costs});
        if (reason) { warnings.add(reason); blocked=true; }
        else {
          repairCount++;
          if (!forecast) subtractBudget(cfg.costs,budget);
          repairLeft=cfg.costs.durationHours;
          pendingTarget=cfg.target;
          if(repairLeft<=EPS) {health=pendingTarget;pendingTarget=null;repairLeft=0;}
          continue;
        }
      }
      // Active wear ceases if the machine has stopped at a documented threshold.
      const stopped = cfg.stop !== null && health !== null && health <= cfg.stop + EPS;
      const wear = cfg.mode === 'active' && (interval.active === false || stopped) ? 0 :
        cfg.mode === 'active' && interval.active === null ? null : multiply(cfg.rate,interval.wearFactor);
      let step=remaining;
      if (wear !== null && wear > 0 && health !== null) {
        // Split at explicit stop, threshold, and lower bound to integrate linear health exactly.
        for (const floor of [cfg.stop, cfg.threshold, 0]) {
          if(floor !== null && health > floor + EPS) {
            const delta=(health-floor)/wear;
            if(delta>EPS) step=Math.min(step,delta);
          }
        }
      }
      if (health === null || (wear === null && step>0)) health=null;
      else health=Math.max(0,health-wear*step);
      if (timeToThresholdHours === null && !thresholdUnknown && cfg.threshold !== null && health !== null && health <= cfg.threshold + EPS)
        timeToThresholdHours=time+step;
      if (health === null) thresholdUnknown=true;
      const nominal = multiply(interval.power,step);
      let actual = null;
      if (interval.power===0 || stopped) actual=0;
      else if (cfg.stop === null || (initialHealth !== null && health !== null && initialHealth > cfg.stop + EPS && health >= cfg.stop-EPS)) {
        // Exiting at the threshold occurs at a single instant, so integrate the
        // preceding interval without including the post-stop endpoint's zero.
        if (cfg.yieldModel==='nominal') actual=nominal;
        else if(cfg.yieldModel==='linear' && initialHealth!==null && health!==null && cfg.max!==null)
          actual=multiply(nominal,(initialHealth+health)/(2*cfg.max));
      }
      nominalEnergy=add(nominalEnergy,nominal); energy=add(energy,actual);
      time+=step; remaining-=step;
      segments.push({startHour:initialTime,hours:step,initialHealthPct:initialHealth,finalHealthPct:health,nominalEnergyKWh:nominal,actualEnergyKWh:actual,state:stopped?'stopped':interval.active===false?'inactive':interval.active===true?'operating':'unknown'});
    }
  }
  return {
    horizonHours:horizon, initialHealthPct:cfg.health, finalHealthPct:rounded(health),
    status:maintenanceStatus(health,cfg.threshold,cfg.critical===null?cfg.stop:cfg.stop===null?cfg.critical:Math.max(cfg.critical,cfg.stop)),
    timeToThresholdHours, thresholdState:timeToThresholdHours!==null?'reached':thresholdUnknown?'unknown':'not-reached-within-horizon',
    nominalEnergyKWh:rounded(nominalEnergy), actualEnergyKWh:rounded(energy),
    lostEnergyKWh:energy===null||nominalEnergy===null?null:rounded(nominalEnergy-energy),
    repairCount, repairCosts:totalCosts(cfg.costs,repairCount), interventions, segments,
    remainingBudget:forecast?null:budget
  };
}

/**
 * Evaluate one physical instance over chronological, constant-state intervals.
 * wearMode + wear rate explicitly select a linear wear estimate, not game telemetry.
 * weatherFactor multiplies nominal kW; independent optional wearFactor multiplies
 * wear rate. Omitted factors mean no configured adjustment; null means unknown.
 * By default no repairs occur. planRepairs=true forecasts threshold interventions;
 * actual simulation applies them only with explicit known sufficient budget/costs.
 */
export function evaluateMaintenance(machine = {}, profile = [], options = {}) {
  const warnings = new Set();
  const cfg = readConfig(machine,options,warnings);
  const intervals = parseProfile(profile,first({...machine,...machine.params,...machine.maintenance},'nominalKW','productionKW'),warnings);
  const result = intervals ? run(cfg,intervals,options,warnings) : null;
  const forecastWarnings = new Set();
  const forecast = result && options.planRepairs===true ? run(cfg,intervals,options,forecastWarnings,true) : null;
  if (options.planRepairs===true) for (const w of forecastWarnings) warnings.add(w);
  const plannedCount=options.planRepairs!==true ? 0 : forecast && !forecastWarnings.size && forecast.finalHealthPct!==null && cfg.threshold!==null ? forecast.repairCount : null;
  const requiredCosts=totalCosts(cfg.costs,plannedCount);
  let costStatus=plannedCount===null?'unknown':plannedCount===0?'not-required':afford(requiredCosts,options.budget)??'sufficient';
  if (costStatus!=='sufficient' && plannedCount>0) warnings.add(costStatus);
  const fallback={horizonHours:null,initialHealthPct:cfg.health,finalHealthPct:null,status:'unknown',timeToThresholdHours:null,thresholdState:'unknown',nominalEnergyKWh:null,actualEnergyKWh:null,lostEnergyKWh:null,repairCount:null,repairCosts:totalCosts(cfg.costs,null),interventions:[],segments:[],remainingBudget:null};
  return {
    ...(result??fallback),
    // If repairs cannot be costed, the independent threshold-only forecast remains visible.
    plannedRepairCount:plannedCount,requiredCosts,costPerRepair:cfg.costs,costStatus,
    forecastInterventions:forecast?.interventions??[],
    model:'manual-simulation', build:cfg.build, provenance:cfg.provenance,
    wearMode:cfg.mode, wearPointsPerHour:cfg.rate, yieldModel:cfg.yieldModel,
    warnings:[...warnings]
  };
}

function addCosts(entries) {
  const resources = new Set(entries.flatMap(e=>Object.keys(e?.materials??{})));
  const unknown=entries.some(e=>e?.materials==null);
  return {
    materials:unknown?null:Object.fromEntries([...resources].map(k=>[k,sum(entries.map(e=>own(e.materials,k)?number(e.materials[k]):0))])),
    energyKWh:sum(entries.map(e=>number(e?.energyKWh))),
    durationHours:sum(entries.map(e=>number(e?.durationHours)))
  };
}

/**
 * Compare independent scenarios without ranking incomplete data. Entries may
 * supply evaluated instance results, or {machine,profile,options,quantity}.
 * Storage, autonomy and residual deficit must come from the electrical engine
 * (not inferred from energy totals, which cannot detect night-time deficits).
 */
export function compareMaintenanceScenarios(scenarios = []) {
  return scenarios.map(s=>{
    const entries=(s.machines??[]).map(entry=>({
      result:entry.result??evaluateMaintenance(entry.machine??entry,entry.profile??s.profile??[],entry.options??s.options??{}),
      quantity:own(entry,'quantity')?(Number.isSafeInteger(entry.quantity)&&entry.quantity>0?entry.quantity:null):1
    }));
    const scale=(field)=>sum(entries.map(({result,quantity})=>multiply(number(result[field]),quantity)));
    const costs=field=>addCosts(entries.map(({result,quantity})=>{
      const c=result[field];
      return totalCosts(readCosts(c),quantity);
    }));
    const nominal=scale('nominalEnergyKWh'),actual=scale('actualEnergyKWh');
    const spent=costs('repairCosts'),required=costs('requiredCosts');
    const net=actual===null||spent.energyKWh===null?null:actual-spent.energyKWh;
    const metrics=s.electrical??{};
    return {
      id:s.id??null,label:s.label??null,model:'manual-simulation',
      componentCount:sum(entries.map(e=>e.quantity)),nominalEnergyKWh:nominal,
      actualEnergyKWh:actual,netEnergyKWh:net,
      lostEnergyKWh:nominal===null||actual===null?null:nominal-actual,
      repairCount:scale('repairCount'),plannedRepairCount:scale('plannedRepairCount'),
      repairCosts:spent,requiredCosts:required,
      usefulEnergyKWh:number(metrics.usefulEnergyKWh),deficitKWh:number(metrics.deficitKWh),
      storageKWh:number(metrics.storageKWh),autonomyHours:number(metrics.autonomyHours),
      warnings:[...new Set(entries.flatMap(e=>e.result.warnings??[]))],ranking:null
    };
  });
}
