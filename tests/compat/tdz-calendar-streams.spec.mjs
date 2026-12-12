import {test,expect} from '@playwright/test';
// EVENT TDZ month (Nathan 2026-11-08): the endurance starts the community streams (« Je streame ce départ ») sit in the
// calendar in violet with the stream's time and the streamer's crew; a stream announced during one of them is shown once;
// the other endurances stay in Endurance. Filters: Tout, Events, Streams, Mes courses.
const pad=value=>String(value).padStart(2,'0');
// Keep fixtures and browser on the same Paris month, even when CI crosses midnight.
const now=new Date('2026-11-25T10:00:00Z'),next=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1));
const month=`${next.getUTCFullYear()}-${pad(next.getUTCMonth()+1)}`,season=`${now.getUTCFullYear()}-${pad(now.getUTCMonth()+1)}`;
// Paris winter or summer time does not matter here: times are given as the site stores them.
const at=(day,time)=>({date:`${month}-${pad(day)}`,time,startsAt:Date.parse(`${month}-${pad(day)}T${time}:00Z`)});
const reg=(id,name,more={})=>({id,name,status:'whole',category:'GT3',...more});
const events=[
  {id:'open-1',name:'OPEN LMU Monza',format:'solo',sim:'lmu',access:'open',details:{type:'OPEN'},rounds:[{circuit:'monza'}],categories:[],version:1,absences:[],
    departures:[{id:'o1',...at(3,'21:00'),availability:[reg('a','Pilote A')],crews:[]}]},
  {id:'safe-ir',name:'SAFE iRacing',format:'solo',sim:'iracing',access:'safe',details:{type:'SAFE'},categories:[],version:1,absences:[],
    departures:[{id:'ir1',...at(4,'21:00'),availability:[],crews:[]}]},
  {id:'safe-ace',name:'SAFE ACE',format:'solo',sim:'ace',access:'safe',details:{type:'SAFE'},categories:[],version:1,absences:[],
    departures:[{id:'ace1',...at(5,'21:00'),availability:[],crews:[]}]},
  {id:'endu-1',name:'Nurburgring Endurance Championship',format:'endurance',circuit:'spa',eventType:'lmu',official:true,categories:['GT3'],durationHours:4,durationMinutes:240,version:1,absences:[],
    departures:[{id:'n1',...at(8,'14:00'),endsAt:at(8,'14:00').startsAt+4*3600000,availability:[reg('r1','La Praline',{streamTime:'13:30',streamEnd:'18:30'}),reg('r2','Paul')],
      crews:[{id:'c1',name:'01',registrationIds:['r1','r2']}]}]},
  {id:'endu-2',name:'6h de Spa',format:'endurance',circuit:'spa',eventType:'special',official:true,categories:['GT3'],durationHours:6,durationMinutes:360,version:1,absences:[],
    departures:[{id:'s1',...at(15,'15:00'),endsAt:at(15,'15:00').startsAt+6*3600000,availability:[reg('r3','Pilote C')],crews:[]}]},
  {id:'stream-same',name:'Stream du Nurburgring',format:'solo',sim:'stream',details:{streamTime:'13:00',activity:'LMU'},categories:[],version:1,absences:[],
    departures:[{id:'x1',...at(8,'13:00'),availability:[],crews:[]}]},
  {id:'stream-free',name:'Soirée setups',format:'solo',sim:'stream',details:{streamTime:'20:30',activity:'Discussion'},categories:[],version:1,absences:[],
    departures:[{id:'x2',...at(19,'20:30'),availability:[],crews:[]}]}
];
for(const width of [1440,390])test(`EVENT TDZ month: streamed endurances, one stream, filters at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:1000});
  await page.clock.setFixedTime(now);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/**',route=>{
    const request=route.request(),url=new URL(request.url());let data={ok:true};
    if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'La Praline',communityIntroSeen:true},access:'member',permissions:['access','endurance','solo_open'],
      soloRaces:true,eventTdz:true,eventTypes:['OPEN','SAFE','BOULOULES','TONDEUZ TRAINING'],tdzSeason:{start:season,months:12,version:1},community:{id:'tdz',slug:'tdz',name:'TDZ',appearance:{}},communities:[]};
    else if(['/api/events','/api/races'].includes(url.pathname))data={events:url.searchParams.get('game')==='iracing'?[]:events};
    else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');localStorage.setItem('calendar-view:solo','month');document.cookie='em_sim=lmu; Path=/';});
  await page.goto('/events/');
  await page.locator('.cal-shift').last().click();
  await expect(page.locator('.cal-month.on')).toHaveAttribute('data-month',month);
  const grid=page.locator('.cal-grid');
  await expect(grid).toBeVisible();
  const logo = grid.locator(width>700?'.cal-cell.t-open .cal-art .event-access-logo':'.cal-line.t-open .cal-mobile-art .event-access-logo').first();
  await expect(logo).toBeVisible();
  expect((await logo.boundingBox()).height).toBeGreaterThanOrEqual(width>700?40:15);
  expect(await grid.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  if(width>700){
    const streamed=grid.locator('.cal-cell.t-stream',{hasText:'Nurburgring'});
    await expect(streamed).toContainText('📺');await expect(streamed).toContainText('Stream 13h30');
    await expect(grid.locator('.cal-cell',{hasText:'Soirée setups'})).toBeVisible();
  }else{
    await expect(grid.locator('.cal-line.t-stream',{hasText:'Nurburgring'})).toContainText('13h30');
  }
  // Type classes remain for semantics, but the colour follows the simulator on both screen sizes.
  const cellClass=width>700?'.cal-cell':'.cal-line';
  for(const [name,sim,type] of [['OPEN LMU Monza','lmu','open'],['SAFE iRacing','iracing','safe'],['SAFE ACE','ace','safe'],['Soirée setups','stream','stream']]){
    const item=grid.locator(`${cellClass}.t-${type}.sim-${sim}`,{hasText:width>700?name:name.replace(/^(OPEN|SAFE) /,'')});
    await expect(item).toBeVisible();
    const [colour,palette]=await item.evaluate(el=>{const css=getComputedStyle(el);return [css.getPropertyValue('--c').trim(),css.getPropertyValue('--sim').trim()];});
    expect(palette).not.toBe('');
    expect(colour).toBe(palette);
  }
  await expect(page.locator('.cal-legend .sim-lmu')).toHaveText('LMU');
  await expect(page.locator('.cal-legend .sim-iracing')).toHaveText('iRacing');
  await expect(page.locator('.cal-legend .sim-ace')).toHaveText('ACE');
  // The stream announced during the streamed start is that start's; the endurance nobody streams stays in Endurance.
  await expect(page.locator('.cal')).not.toContainText('Stream du Nurburgring');
  await expect(page.locator('.cal')).not.toContainText('6h de Spa');
  await expect(page.getByRole('button',{name:'Events TDZ',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Tout',exact:true}).click();
  await expect(page.locator('.cal')).toContainText('6h de Spa');
  const endu=grid.locator(width>700?'.cal-cell.is-endurance':'.cal-line.is-endurance',{hasText:'6h de Spa'});
  await expect(endu).toBeVisible();
  await expect(endu.locator('.cal-sim-mark')).toHaveText('LMU');
  await expect(endu.locator('.cal-duration')).toHaveText('6H');
  await expect(endu).not.toContainText('15h');
  await grid.locator(`${width>700?'.cal-num':'.cal-tap'}[data-day="${month}-15"]`).click();
  await expect(page.locator('.cal-side')).toContainText('15h');
  const photo=endu.locator('.endurance-card-head');
  expect(await photo.evaluate(el=>getComputedStyle(el,'::before').display)).not.toBe('none');
  expect(await photo.evaluate(el=>getComputedStyle(el,'::before').backgroundImage)).toContain('/spa.webp');
  await page.getByRole('button',{name:'Events TDZ',exact:true}).click();
  await expect(page.locator('.cal')).not.toContainText('6h de Spa');
  // The day number selects the day; clicking an event itself opens that race.
  await grid.locator(`${width>700?".cal-num":".cal-tap"}[data-day="${month}-08"]`).click();
  await expect(page.locator('.cal-side')).toContainText('Stream 13h30 · départ 14h · Équipage 01 · La Praline · Paul');
  if(info.project.name.startsWith('chromium'))await page.screenshot({path:test.info().outputPath(`calendrier-${width}.png`),fullPage:true});
  await page.getByRole('button',{name:'Events TDZ',exact:true}).click();
  await page.getByRole('button',{name:'📺 Streams'}).click();
  await expect(page.locator('.cal')).not.toContainText('OPEN LMU Monza');
  await expect(page.locator('.cal')).toContainText('Soirée setups');
  await page.getByRole('button',{name:'📺 Streams'}).click();
  await page.getByRole('button',{name:'Events TDZ',exact:true}).click();
  await expect(page.locator('.cal')).toContainText('OPEN LMU Monza');
  await expect(page.locator('.cal')).toContainText('Soirée setups');
  expect(errors).toEqual([]);
});

// The real case (Nathan 2026-11-08 12h): La Praline streams an iRacing endurance today, seen from the events' list and
// from the home's « Events » filter, with a stream announced too. Both show the stream once, through the endurance.
for(const scenario of [
  {name:'same week',now:'2026-11-25T11:00:00Z',start:'2026-11-25T13:00:00Z',date:'2026-11-25',nextWeek:false},
  {name:'Sunday to Monday',now:'2026-11-29T22:00:00Z',start:'2026-11-30T13:00:00Z',date:'2026-11-30',nextWeek:true}
])test(`a streamed iRacing endurance shows in the events list and under the home « Events » filter (${scenario.name})`,async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  // Fixed Paris dates, including a Sunday evening when the race is in the next week.
  // Match the date, clock and timestamp that the real API supplies.
  await page.clock.setFixedTime(new Date(scenario.now));
  const start=Date.parse(scenario.start),date=scenario.date,nextWeek=scenario.nextWeek;
  const endu={id:'endu-ir',name:'Nurburgring Endurance Championship',format:'endurance',circuit:'iracing-spa',eventType:'lmu',official:true,categories:['GT3'],durationHours:4,durationMinutes:240,version:1,absences:[],
    departures:[{id:'n1',date,time:'14:00',startsAt:start,endsAt:start+4*3600000,availability:[{id:'r1',name:'La Praline',status:'whole',category:'GT3',streamTime:'13:30'}],crews:[]}]};
  const live={id:'stream-ir',name:'Stream du Nurburgring',format:'solo',sim:'stream',details:{streamTime:'13:30',activity:'iRacing'},categories:[],version:1,absences:[],
    departures:[{id:'x1',date,time:'13:30',startsAt:start-30*60000,availability:[],crews:[]}]};
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url());let data={ok:true};
    if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Nathan',communityIntroSeen:true},access:'member',permissions:['access','endurance','solo_open'],
      soloRaces:true,eventTdz:true,eventTypes:['OPEN','SAFE'],community:{id:'tdz',slug:'tdz',name:'TDZ',appearance:{}},communities:[]};
    else if(['/api/events','/api/races'].includes(url.pathname))data={events:url.searchParams.get('game')==='iracing'?[endu]:[live]};
    else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');localStorage.setItem('calendar-view:solo','list');localStorage.setItem('em_week_filters','["event"]');document.cookie='em_sim=lmu; Path=/';});
  await page.goto('/events/');
  await expect(page.locator('.week-label')).toContainText('Cette semaine');
  if(nextWeek)await page.getByRole('button',{name:'Semaine suivante'}).click();
  await expect(page.locator('.week-label')).toContainText(nextWeek?'La semaine prochaine':'Cette semaine');
  const list=page.locator('.event-agenda');
  await expect(list).toContainText('📺 Stream 13h30 · Nurburgring Endurance Championship');
  await expect(list).not.toContainText('Stream du Nurburgring');
  // /events/ is canonicalized by the SPA to /lmu/#accueil via replaceState.
  // Navigating to that same URL is not a guaranteed document reload (Firefox).
  // Switch the actual view in place and verify that the chosen week stays selected.
  await expect(page).toHaveURL(/\/lmu\/#accueil$/);
  await page.getByRole('button',{name:'Semaine',exact:true}).click();
  await expect(page.locator('.week-label')).toContainText(nextWeek?'La semaine prochaine':'Cette semaine');
  const card=page.locator('.week-grid :is(.week-block,.agenda-endurance)').filter({hasText:'Nurburgring Endurance Championship'});
  await expect(card).toBeVisible();
  await expect(page.locator('.week-grid')).not.toContainText('Stream du Nurburgring');
  // The actual Home action must reset the date, without losing the selected view.
  await page.getByRole('button',{name:'Calendrier',exact:true}).click();
  await expect(page.locator('.week-label')).toContainText('Cette semaine');
  if(nextWeek){
    await expect(card).toHaveCount(0);
    await page.getByRole('button',{name:'Semaine suivante'}).click();
    await expect(card).toBeVisible();
  }
  // A real fresh document load must reset the date too.
  await page.reload();
  await expect(page.locator('.week-label')).toContainText('Cette semaine');
  expect(errors).toEqual([]);
});

test('TDZ logo and endurance photo share compact geometry in the home on desktop and mobile',async({page},info)=>{
  const mobile=(page.viewportSize()?.width||0)<=760;
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-11-25T10:00:00Z'));
  const date='2026-11-25', startsAt=Date.parse(date+'T20:00:00Z');
  const departure={id:'start',date,time:'21:00',startsAt,endsAt:startsAt+3600000,availability:[],crews:[]};
  const tdz={id:'tdz-sample',name:'Course TDZ de test avec un titre particulièrement long pour vérifier le panneau du logo lorsque les informations occupent plusieurs lignes',format:'solo',sim:'lmu',access:'safe',details:{type:'SAFE',streamTime:'21:00',streamEnd:'23:00'},
    circuit:'cota',rounds:[{circuit:'cota',durationMinutes:30,practice:10,qualifying:5}],categories:[],version:1,absences:[],departures:[departure]};
  const streamCard={id:'stream-card-sample',name:'Stream test carte',format:'solo',sim:'stream',details:{streamTime:'21:00',streamUrl:'https://www.youtube.com/watch?v=test'},categories:[],version:1,absences:[],departures:[departure]};
  const endu={id:'endurance-sample',name:'Course endurance de test',format:'endurance',circuit:'cota',eventType:'lmu',
    categories:['Hypercar'],durationMinutes:120,version:1,details:{},absences:[],departures:[12,14,16,20].map(h=>({...departure,id:'endurance-start-'+h,time:(h+1)+':00',startsAt:Date.parse(date+'T'+h+':00:00Z'),endsAt:Date.parse(date+'T'+h+':00:00Z')+120*60000}))};
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url());
    let data={ok:true};
    if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Nathan',communityIntroSeen:true},access:'member',permissions:['access','endurance','solo_safe'],
      soloRaces:true,eventTdz:true,eventTypes:['OPEN','SAFE'],community:{id:'tdz',slug:'tdz',name:'TDZ',appearance:{}},communities:[]};
    else if(['/api/events','/api/races'].includes(url.pathname))data={events:url.searchParams.get('game')==='iracing'?[]:[tdz,endu,streamCard]};
    else if(url.pathname==='/api/participants')data={participants:[]};
    else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({json:data});
  });
  await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');document.cookie='em_sim=lmu; Path=/';});
  await page.goto('/lmu/#accueil');
  await page.getByRole('button',{name:'Tout',exact:true}).click();
  const enduranceSelector=mobile?'.week-endurance-agenda .agenda-endurance':'.week-block.is-endurance';
  const track=page.locator(enduranceSelector+' .endurance-card-head').first();
  const week=page.locator('.week-block.tdz-event-artwork',{hasText:tdz.name});
  const geometry=(element,pseudo)=>[parseFloat(getComputedStyle(element,pseudo).width),parseFloat(getComputedStyle(element,pseudo).height),getComputedStyle(element,pseudo).clipPath,getComputedStyle(element,'::after').clipPath];
  await expect(track).toBeVisible();
  const reference=await track.evaluate(geometry,null);
  const weekPanel=await week.evaluate(geometry,'::before');
  if(!mobile){expect(weekPanel[0]).toBeCloseTo(reference[0],1);expect(weekPanel.slice(2)).toEqual(reference.slice(2));}
  const enduWeek=page.locator(enduranceSelector);
  await expect(enduWeek.locator(mobile?'.race-start':'.week-plan-row')).toHaveCount(4);
  if(mobile){await expect(enduWeek.locator('.event-category-badge')).toHaveCount(1);await expect(enduWeek.locator('.event-category-badge')).toContainText('Hypercar');}
  const [enduranceHeight,tdzHeight]=await Promise.all([enduWeek.evaluate(el=>el.clientHeight),week.evaluate(el=>el.clientHeight)]);
  expect(reference[1]).toBeGreaterThan(104);
  expect(weekPanel[1]).toBeGreaterThan(104);
  expect(reference[1]).toBeCloseTo(enduranceHeight,mobile?-1:0);
  expect(weekPanel[1]).toBeCloseTo(tdzHeight,0);
  expect(await week.evaluate(el=>parseFloat(getComputedStyle(el,'::after').height))).toBeCloseTo(tdzHeight,0);
  expect(reference[2]).toContain('polygon');
  const tint=card=>card.evaluate(el=>getComputedStyle(el).backgroundImage);
  const weekBackground=await tint(week);
  expect(weekBackground).toContain('linear-gradient(160deg');
  await expect(week.locator('.week-block-kind')).toBeVisible();
  await expect(week.locator('.week-block-plan')).toBeVisible();
  expect(await week.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  const weekLogo=await week.locator('.week-block-head').boundingBox();
  const weekTitle=await week.locator('.week-block-title').boundingBox();
  expect(weekLogo.x+weekLogo.width).toBeLessThanOrEqual(weekTitle.x+1);
  await page.getByRole('button',{name:'Liste',exact:true}).click();
  const list=page.locator('.tdz-agenda .race-card.tdz-event-artwork',{hasText:tdz.name});
  await expect(list.locator('.solo-card-stream')).toBeVisible();
  await expect(list.locator('.solo-card-start')).toBeVisible();
  await expect(list.locator('.solo-fill-copy')).toBeVisible();
  await expect(list.locator('.solo-fill-bar')).toHaveCount(0);
  const streamList=page.locator('.tdz-agenda .stream-event-card',{hasText:streamCard.name});
  await expect(streamList).toBeVisible();
  await expect(streamList).not.toContainText('Horaires de Paris');
  await expect(streamList.locator('.stream-button')).toBeVisible();
  await expect(list.locator('img.event-access-logo')).toHaveAttribute('src','/images/event-access/safe-lmu.png');
  const listArt=list.locator('.race-card-type-logo');
  const listPanel=await listArt.evaluate(geometry,null);
  const enduList=page.locator('.tdz-agenda .race-card.is-endurance .endurance-card-head').first();
  await expect(enduList).toBeVisible();
  const listReference=await enduList.evaluate(geometry,null);
  expect(listPanel[0]).toBeCloseTo(listReference[0],1);
  // List artwork shares the week diagonal and width, not a fixed height.
  expect(listPanel.slice(2)).toEqual(listReference.slice(2));
  const [a,h,f,body,photo,enduBody,starts,fill]=await Promise.all([
    listArt.boundingBox(),list.locator('.race-head').boundingBox(),list.locator('.solo-card-foot').boundingBox(),
    list.locator('.race-card-body').boundingBox(),enduList.boundingBox(),
    page.locator('.tdz-agenda .race-card.is-endurance .race-card-body').first().boundingBox(),
    page.locator('.tdz-agenda .race-card.is-endurance .race-starts').first().boundingBox(),
    page.locator('.tdz-agenda .race-card.is-endurance .race-fill').first().boundingBox()
  ]);
  expect(a.height).toBeCloseTo(body.height,0);
  expect(photo.height).toBeCloseTo(enduBody.height,0);
  expect(a.x+a.width).toBeLessThanOrEqual(h.x+1);
  expect(f.x).toBeGreaterThanOrEqual(a.x+a.width-1);
  expect(f.y+f.height).toBeLessThanOrEqual(a.y+a.height+1);
  expect(starts.x).toBeGreaterThanOrEqual(photo.x+photo.width-1);
  expect(fill.x).toBeGreaterThanOrEqual(photo.x+photo.width-1);
  await expect(page.locator('.tdz-agenda .race-card.is-endurance .race-date')).toBeHidden();
  await expect(page.locator('.tdz-agenda .race-card.is-endurance .race-day > em')).toBeHidden();
  expect(await list.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(0);
  if(mobile)expect(await tint(list.locator('.race-card-body'))).toBe(weekBackground);
  if(!mobile&&await page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches)){
    await list.hover();
    expect(await tint(list.locator('.race-card-body'))).toContain('linear-gradient(160deg');
    expect(await listArt.evaluate(geometry,null)).toEqual(listPanel);
    await page.mouse.move(0,0);
  }
  if(info.project.name.startsWith('chromium')||info.project.name.startsWith('android'))await list.screenshot({path:info.outputPath('tdz-list.png')});
  const tap=async card=>{
    if(await page.evaluate(()=>navigator.maxTouchPoints>0))await card.tap();
    else await card.click();
  };
  await tap(list);
  await expect(page.locator('.race-header h1')).toContainText(tdz.name);
  await page.goto('/lmu/#accueil');
  await page.getByRole('button',{name:'Semaine',exact:true}).click();
  await tap(week);
  await expect(page.locator('.race-header h1')).toContainText(tdz.name);
  await page.goto('/lmu/#accueil');
  await tap(page.locator(enduranceSelector));
  await expect(page.locator('.race-header h1')).toContainText(endu.name);
  expect(errors).toEqual([]);
});

test('mobile week and list use the same endurance layout regardless of daily registration counts',async({page})=>{
  test.skip((page.viewportSize()?.width||0)>760,'mobile agenda');
  await page.setViewportSize({width:390,height:844});
  await page.clock.setFixedTime(new Date('2026-12-14T08:00:00Z'));
  const days=['2026-12-18','2026-12-19'];
  const event={id:'watkins-multi-day',name:'6h de Watkins Glen',format:'endurance',circuit:'watkins-glen',eventType:'special',official:true,
    categories:['Hypercar','LMP2','GT3'],durationMinutes:360,version:1,details:{},absences:[],
    departures:days.flatMap((date,index)=>[4,10,14,18,23].map(h=>{
      const time=String(h).padStart(2,'0')+':00',startsAt=Date.parse(date+'T'+time+':00+01:00');
      return {id:date+'-'+h,date,time,startsAt,endsAt:startsAt+21600000,crews:[],availability:index===1&&h===14?[1,2,3].map(n=>({id:'reg-'+n,participantId:'pilot-'+n,category:'GT3',status:'whole'})):[]};
    }))};
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url());let data={ok:true};
    if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Nathan',communityIntroSeen:true},access:'member',permissions:['access','endurance','solo_safe'],soloRaces:true,eventTdz:true,eventTypes:['OPEN','SAFE'],community:{id:'tdz',slug:'tdz',name:'TDZ',appearance:{}},communities:[]};
    else if(['/api/events','/api/races'].includes(url.pathname))data={events:url.searchParams.get('game')==='iracing'?[]:[event]};
    else if(url.pathname==='/api/participants')data={participants:[]};
    else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({json:data});
  });
  await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');document.cookie='em_sim=lmu; Path=/';});
  await page.goto('/lmu/#accueil');
  await page.getByRole('button',{name:'Semaine',exact:true}).click();
  const inspect=async selector=>{
    const cards=page.locator(selector).filter({hasText:event.name});
    await expect(cards).toHaveCount(2);
    for(let i=0;i<2;i++){
      const card=cards.nth(i),times=card.locator('.race-start'),categories=card.locator('.event-category-badge');
      await expect(times).toHaveCount(5);
      await expect(categories).toHaveCount(3);
      await expect(categories.last()).toContainText(i?'3 inscrits':'0 inscrit');
      const rows=await categories.evaluateAll(els=>els.map(el=>Math.round(el.getBoundingClientRect().top)));
      expect(new Set(rows).size).toBe(1);
      const timeRows=await times.evaluateAll(els=>els.map(el=>Math.round(el.getBoundingClientRect().top)));
      expect(new Set(timeRows).size).toBe(1);
      expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    }
    return cards.evaluateAll(els=>els.map(el=>el.querySelector('.race-card-content').innerHTML));
  };
  await inspect('.week-endurance-agenda .agenda-endurance');
  await page.getByRole('button',{name:'Liste',exact:true}).click();
  await inspect('.tdz-agenda .agenda-endurance');
});
