// Public, shareable event targets. The server remains the authority for all permissions.
const UUID=/^[a-f0-9-]{36}$/i;
export function eventHash(eventId,{departureId,crewId,registrationId,view}={}){
  const params=new URLSearchParams({event:eventId});
  for(const [key,value] of [['departure',departureId],['crew',crewId],['registration',registrationId]])if(value&&UUID.test(value))params.set(key,value);
  if(['availability','crews','reviews'].includes(view))params.set('view',view);
  return '#'+params.toString();
}
export function eventTarget(hash){
  const params=new URLSearchParams(String(hash).replace(/^#/,''));
  const eventId=params.get('event');
  if(!eventId||!UUID.test(eventId))return null;
  const target={page:'event',eventId};
  for(const [key,field] of [['departure','departureId'],['crew','crewId'],['registration','registrationId']]){const value=params.get(key);if(value&&UUID.test(value))target[field]=value;}
  if(['availability','crews','reviews'].includes(params.get('view')))target.view=params.get('view');
  return target;
}
export function eventHref(game,eventId,focus={}){
  return '/'+(game==='iracing'?'iracing':'lmu')+'/'+eventHash(eventId,focus);
}
