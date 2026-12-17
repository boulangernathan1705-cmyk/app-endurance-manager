import test from 'node:test';
import assert from 'node:assert/strict';
import {GAME_CATALOGS} from '../shared/catalog.mjs';
import {shortCircuitName,calendarWeather,calendarOwnEntry} from '../front/calendar-card-labels.mjs';

test('calendar short names cover all named LMU and iRacing circuits, without extending them',()=>{
  const alreadyShort=new Set(['interlagos','iracing-hungaroring','iracing-red-bull-ring','iracing-road-america','iracing-sachsenring']);
  for(const [game,{circuits}] of Object.entries(GAME_CATALOGS)){
    for(const circuit of circuits){
      const label=shortCircuitName(circuit.id,circuit.name);
      assert.ok(label.length<=circuit.name.length,circuit.id);
      if(!circuit.random&&!circuit.id.endsWith('-tbd')&&!alreadyShort.has(circuit.id))
        assert.notEqual(label,circuit.name,circuit.id);
    }
    assert.equal(new Set(circuits.map(c=>shortCircuitName(c.id,c.name))).size,circuits.length,game);
  }
  assert.equal(shortCircuitName('imola','Autodromo Enzo e Dino Ferrari (Imola)'),'Imola');
  assert.equal(shortCircuitName('iracing-vir','Virginia International Raceway'),'VIR');
  assert.equal(shortCircuitName('watkins-glen','Watkins Glen International (Grand Prix)'),'Watkins Glen GP');
  assert.equal(shortCircuitName('watkins-glen-short','Watkins Glen International (Short)'),'Watkins Glen Short');
  assert.equal(shortCircuitName('indianapolis','Indianapolis Motor Speedway (Road Course)'),'Indianapolis Road');
  assert.equal(shortCircuitName('iracing-indianapolis','Indianapolis Motor Speedway'),'Indianapolis');
  assert.equal(shortCircuitName('Circuit de Barcelona-Catalunya','Circuit de Barcelona-Catalunya'),'Barcelona');
  assert.equal(shortCircuitName('Spa - layout custom','Spa - layout custom'),'Spa - layout custom');
  assert.equal(shortCircuitName('unknown','Unknown Custom Track'),'Unknown Custom Track');
});

test('weather icons represent only known conditions; dry is not inferred to be sunny',()=>{
  assert.deepEqual(calendarWeather({weather:'dry'}),{kind:'dry',label:'Sec'});
  assert.deepEqual(calendarWeather({weather:'rain'}),{kind:'rain',label:'Pluie'});
  assert.deepEqual(calendarWeather({weather:'mixed'}),{kind:'mixed',label:'Variable'});
  assert.deepEqual(calendarWeather({weatherSlots:['clear','clear']}),{kind:'sun',label:'Dégagé'});
  assert.deepEqual(calendarWeather({weatherSlots:['overcast','mostlyCloudy']}),{kind:'cloud',label:'Couvert → Très nuageux'});
  assert.deepEqual(calendarWeather({weatherSlots:['clear','partlyCloudy']}),{kind:'partly',label:'Dégagé → Partiellement nuageux'});
  assert.deepEqual(calendarWeather({weatherSlots:['clear','overcastRain','clear']}),{kind:'mixed',label:'Dégagé → Couvert, pluie → Dégagé'});
  assert.deepEqual(calendarWeather({weatherSlots:['overcastRain','overcastStorm']}),{kind:'storm',label:'Couvert, pluie → Couvert, orage'});
  assert.equal(calendarWeather({weatherSlots:['unknown']}),null);
  assert.equal(calendarWeather({weather:'unknown'}),null);
  assert.equal(calendarWeather(null),null);
});

test('crew count and personal status are independent across all starts',()=>{
  const unrelated={name:'Autre équipage',registrationIds:['other']};
  const departure={availability:[{id:'me-1',mine:true,status:'whole'}],crews:[unrelated]};
  const next={availability:[{id:'me-2',mine:true,status:'whole'}],crews:[{name:'Mon équipage',registrationIds:['me-2']}]};
  assert.equal(calendarOwnEntry([{departure},{departure:next}]).crew.name,'Mon équipage');
  assert.equal(calendarOwnEntry([{departure}]).crew,null);
  assert.equal(calendarOwnEntry([{departure:{...departure,availability:[{id:'other',mine:false,status:'whole'}]}}]),null);
  assert.equal(calendarOwnEntry([{departure:next}],true).crew,null);
});
