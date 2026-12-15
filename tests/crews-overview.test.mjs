import test from 'node:test';
import assert from 'node:assert/strict';
import {availableMinutes,crewReady,groupStarts,overviewStats,groupMatches,compareAvailability,compositionPreview,crewSuggestions,remainingAvailability,concurrentEntries,departureCoverage,proposeComposition,movePreview} from '../front/crews-overview.mjs';
const event={id:'race',durationMinutes:150,categories:['GT3','Hypercar']};
const reg=(id,name,status,category='GT3',foreign=false)=>({id,participantId:id,name,status,category,foreign});
const a=reg('a','Alex','whole'),b=reg('b','Bob','h2,h3'),c=reg('c','Camille','unavailable'),foreign=reg('f','Foreign','whole','GT3',true);
const d1={id:'s1',availability:[a,b,c,foreign]},d2={id:'s2',availability:[{...a,status:'h1'},c]},d3={id:'s3',tbd:true,availability:[a]};
test('availability compares exact minutes, category, unknown and unavailable without foreign entries',()=>{
 const result=compareAvailability(event,[d1,d2,d3],'GT3');
 assert.equal(availableMinutes(event,b),90);
 assert.equal(result.starts.length,2);
 assert.deepEqual(result.rows.map(row=>[row.name,...row.cells.map(cell=>cell.kind)]),[['Alex','whole','partial'],['Bob','partial','unknown'],['Camille','unavailable','unavailable']]);
 assert.deepEqual(result.totals,[{pilots:2,minutes:240},{pilots:1,minutes:60}]);
});
test('readiness requires a selected car and full coverage, independently of recruitment',()=>{
 const crew={locked:true,car:'Ferrari',registrationIds:['a']};
 assert.equal(crewReady(event,d1,crew),true);
 assert.equal(crewReady(event,d1,{...crew,locked:false}),true);
 assert.equal(crewReady(event,d1,{...crew,car:''}),false);
 assert.equal(crewReady(event,d1,{...crew,registrationIds:['b']}),false);
});
test('grouping counts a waiting pilot once per event and keeps incomplete crews in todo',()=>{
 const group=groupStarts([{event,game:'lmu',departure:d1,alone:[{main:a}],requests:[],crews:[]},{event,game:'lmu',departure:d2,alone:[{main:a}],requests:[],crews:[{locked:true,car:'',registrationIds:[]}]}])[0];
 assert.equal(group.starts.length,2);
 assert.deepEqual(overviewStats([group]),{pilots:1,requests:0,incomplete:1,ready:0});
 assert.equal(groupMatches(group,'todo'),true);
 assert.equal(groupMatches(group,'ready'),false);
});

test('draft preview counts distinct drivers, fractional hours, gaps and common car preferences',()=>{
 const result=compositionPreview(event,[{...a,status:'h1,h2',cars:['Porsche','Ferrari']},{...b,status:'h2',cars:['Ferrari']},{...b,id:'duplicate',status:'whole'},foreign,c]);
 assert.deepEqual(result.slots.map(slot=>[slot.count,slot.minutes]),[[1,60],[2,60],[0,30]]);
 assert.equal(result.covered,120);assert.equal(result.missing,30);assert.equal(result.fragile,60);
 assert.deepEqual(result.commonCars,['Ferrari']);
 const any=compositionPreview(event,[{...a,carAny:true,cars:['Porsche']},{...b,cars:['Ferrari']}]);
 assert.deepEqual(any.commonCars,['Ferrari']);
 assert.deepEqual(compositionPreview(event,[{...a,cars:['Porsche']},{...b,cars:['Ferrari']}]).commonCars,[]);
});

test('suggestions favor missing coverage, stay advisory and avoid selected or foreign pilots',()=>{
 const selected={...a,status:'h1',cars:['Ferrari'],preferredPilot:'Bob'};
 const bob={...b,status:'h2,h3',cars:['Ferrari']};
 const cam={...c,status:'h1',cars:['Porsche']};
 const ranked=crewSuggestions(event,[selected,bob,cam,foreign],[selected],'GT3');
 assert.equal(ranked[0].reg.id,'b');assert.equal(ranked[0].gain,90);assert.equal(ranked[0].wishes,1);
 assert.equal(remainingAvailability(event,[selected,bob,cam],[selected,bob],'GT3').count,1);
 assert.equal(departureCoverage(event,[{...d1,crews:[{registrationIds:['a']}]}],'GT3')[0].available.missing,60);
});
test('concurrent entries stay in the community and preserve assigned entries on other starts',()=>{
 const stamp=Date.parse('2030-11-06T09:00:00Z');
 const selected={...a,community:{id:'local'}};
 const first={id:'s1',startsAt:stamp,availability:[selected,{...selected,id:'other-category',category:'Hypercar'}]};
 const second={id:'s2',startsAt:stamp+3600000,availability:[{...selected,id:'same-day'},{...selected,id:'foreign',foreign:true},{...selected,id:'other-community',community:{id:'other'}}]};
 const third={id:'s3',startsAt:stamp+86400000,availability:[{...selected,id:'other-day'},{...selected,id:'assigned'}],crews:[{registrationIds:['assigned']}]};
 const race={...event,departures:[first,second,third]};
 assert.deepEqual(concurrentEntries(race,first,[selected],{communityId:'local'}).map(x=>x.reg.id),['other-category','same-day']);
 assert.deepEqual(concurrentEntries(race,first,[selected],{communityId:'local',categoryEntry:true}).map(x=>x.reg.id),['other-category','same-day','other-day']);
});

test('propose from zero and preview moves without changing existing registrations',()=>{
 const first={...a,status:'h1',cars:['Ferrari'],preferredPilot:'Bob'},second={...b,status:'h2,h3',cars:['Ferrari']};
 const proposal=proposeComposition(event,[first,second,foreign])[0];
 assert.deepEqual(proposal.regs.map(reg=>reg.id).sort(),['a','b']);
 assert.equal(proposal.preview.covered,150);
 const crew={category:'GT3',registrationIds:['a','b']},source={availability:[first,second]};
 assert.deepEqual(movePreview(event,source,crew,{availability:[first]}).blocked,['Bob']);
 assert.equal(movePreview(event,source,crew,{availability:[first,second]}).preview.covered,150);
});
