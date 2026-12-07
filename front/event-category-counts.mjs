// Count distinct registered pilots per displayed category in one traversal of the race.
// Keep the original participantId || id identity and unavailable exclusion.
export function eventCategoryCounts(event){
  const pilotsByCategory=new Map(event.categories.map(category=>[category,new Set()]));
  for(const departure of event.departures){
    for(const reg of departure.availability){
      if(reg.status==='unavailable')continue;
      pilotsByCategory.get(reg.category)?.add(reg.participantId||reg.id);
    }
  }
  return new Map([...pilotsByCategory].map(([category,pilots])=>[category,pilots.size]));
}
