// Main navigation: same ordering and access predicates for SPA and standalone pages.
export function mainNavigation(session,game='lmu'){
  const sim=game==='iracing'?'iracing':'lmu',base='/'+sim+'/';
  if(session.access!=='member')return [];
  const items=[{href:base+'#accueil',label:'Calendrier',css:'nav-week-button',action:'week'}];
  if(session.timeAttackPreview===true)items.push({href:base+'#time-attack',label:'Time Attack',css:'nav-time-attack-button',action:'time-attack'});
  items.push({href:base+'#inscriptions',label:'Mes inscriptions',css:'nav-entries-button',action:'my-entries'});
  if((session.permissions||[]).includes('crews'))items.push({href:base+'#equipages',label:'Équipages',css:'nav-crews-button',action:'crews-page'});
  if(session.combos===true)items.push({href:'/simhub.html',label:'Espace pilote',css:'nav-plugin-button'});
  return items;
}
