// Canonical identities shared by the read-only LMU catalogue and the feedback API.
const norm=value=>String(value??'').trim().normalize('NFC').toLowerCase();
export const raceTopic=(week,rank,race)=>JSON.stringify(['lmu',week,rank,norm(race.name||race.title),norm(race.circuit)]);
export const roundTopic=(season,series,round)=>JSON.stringify(['champ',String(season?.season??season?.startDate??''),norm(series.name),String(round.weekNumber??round.weekStart)]);
export const timeAttackTopic=c=>JSON.stringify(['ta',c.month,c.sim]);
