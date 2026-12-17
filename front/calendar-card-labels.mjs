import {GAME_CATALOGS,RACE_SKIES,RACE_WEATHERS} from '../shared/catalog.mjs';

// Familiar names rather than sponsors / administrative names; keep explicit layouts.
const SHORT_NAMES = Object.freeze({
  adelaide:'Adelaide', aragon:'Aragón', bahrain:'Bahreïn', barber:'Barber',
  barcelona:'Barcelona', bathurst:'Bathurst', 'brands-hatch':'Brands Hatch',
  cadwell:'Cadwell Park', charlotte:'Charlotte Roval', chicago:'Chicago',
  coronado:'Coronado', cota:'COTA', daytona:'Daytona', detroit:'Detroit Belle Isle',
  donington:'Donington Park', fuji:'Fuji', hockenheim:'Hockenheim',
  hungaroring:'Hungaroring', imola:'Imola', indianapolis:'Indianapolis',
  interlagos:'Interlagos', jerez:'Jerez', knockhill:'Knockhill',
  'laguna-seca':'Laguna Seca', ledenon:'Lédenon', 'le-mans':'Le Mans',
  'lime-rock':'Lime Rock', 'long-beach':'Long Beach', lusail:'Lusail',
  'magny-cours':'Magny-Cours', mexico:'Mexico', miami:'Miami', 'mid-ohio':'Mid-Ohio',
  misano:'Misano', montreal:'Montréal', monza:'Monza', mosport:'Mosport',
  motegi:'Motegi', mugello:'Mugello', navarra:'Navarra',
  'new-hampshire':'New Hampshire', nordschleife:'Nordschleife / Combined',
  'nurburgring-gp':'Nürburgring GP', okayama:'Okayama', 'oran-park':'Oran Park',
  oschersleben:'Oschersleben', 'oulton-park':'Oulton Park', 'paul-ricard':'Paul Ricard',
  'phillip-island':'Phillip Island', phoenix:'Phoenix', portimao:'Portimão',
  portland:'Portland', 'red-bull-ring':'Red Bull Ring', 'road-america':'Road America',
  'road-atlanta':'Road Atlanta', rudskogen:'Rudskogen', sachsenring:'Sachsenring',
  sandown:'Sandown', sebring:'Sebring', silverstone:'Silverstone', snetterton:'Snetterton',
  sonoma:'Sonoma', spa:'Spa-Francorchamps', 'st-petersburg':'St. Petersburg',
  'summit-point':'Summit Point', suzuka:'Suzuka', 'the-bend':'The Bend',
  thruxton:'Thruxton', tsukuba:'Tsukuba', vir:'VIR', 'watkins-glen':'Watkins Glen',
  'watkins-glen-short':'Watkins Glen Short', 'willow-springs':'Willow Springs',
  winton:'Winton', zandvoort:'Zandvoort', zolder:'Zolder'
});
const VARIANTS = Object.freeze({indianapolis:'Indianapolis Road', 'watkins-glen':'Watkins Glen GP'});
const normalize = value => String(value||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
const catalog = Object.values(GAME_CATALOGS).flatMap(game=>game.circuits);
const byId = new Map(catalog.map(track=>[track.id,track]));
const byName = new Map(catalog.map(track=>[normalize(track.name),track]));

export function shortCircuitName(id, fullName) {
  // Free-text tracks on other simulators can use a known exact catalogue name.
  // Never guess or discard a custom layout, rally stage, or unknown circuit.
  const track=byId.get(id)||byName.get(normalize(fullName));
  if(!track)return fullName;
  return VARIANTS[track.id]||SHORT_NAMES[track.id.replace(/^iracing-/,'')]||fullName;
}

// Dry conditions do not establish that the sky is sunny.
const skyKind=sky=>/Storm/.test(sky)?'storm':/Rain|Drizzle/.test(sky)?'rain':sky==='clear'?'sun':sky==='lightClouds'||sky==='partlyCloudy'?'partly':'cloud';
export function calendarWeather(details={}) {
  const slots=(Array.isArray(details?.weatherSlots)?details.weatherSlots:[]).filter(sky=>Object.hasOwn(RACE_SKIES,sky));
  if(slots.length){
    const kinds=slots.map(skyKind), distinct=new Set(kinds);
    return {kind:distinct.has('storm')?'storm':distinct.size>1?(distinct.has('rain')?'mixed':'partly'):kinds[0],label:slots.map(sky=>RACE_SKIES[sky]).filter((label,index,all)=>index===0||label!==all[index-1]).join(' → ')};
  }
  const label=Object.hasOwn(RACE_WEATHERS,details?.weather)?RACE_WEATHERS[details.weather]:'';
  return label?{kind:details.weather,label}:null;
}

/** A personal status is never the global crew count. Prefer a real assignment
 * on any of the selected day's starts, not just the first own registration. */
export function calendarOwnEntry(starts,solo=false) {
  const entries=(starts||[]).flatMap(({departure})=>(departure.availability||[])
    .filter(reg=>reg.mine&&reg.status!=='unavailable')
    .map(reg=>({reg,departure,crew:solo?null:(departure.crews||[]).find(crew=>
      (crew.registrationIds||[]).some(id=>String(id)===String(reg.id)))||null})));
  return entries.find(entry=>entry.crew)||entries.find(entry=>!entry.reg.waitlistPosition)||entries[0]||null;
}
