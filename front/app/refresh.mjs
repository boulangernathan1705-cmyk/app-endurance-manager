import {invalidateOtherEndurances} from './core.mjs';
import {revealCreatedEvent} from './tdz-home-state.mjs';
import {renderTimeAttack} from './time-attack-preview.mjs';
import {state,load,ensureTimeAttackFresh} from './core.mjs';
import {renderNav,renderHome} from './home-view.mjs';
import {renderEvent} from './event-view.mjs';
import {renderMyEntries} from './entries-view.mjs';
import {renderWeek} from './week-view.mjs';
import {renderCrewsPage} from './crews-page.mjs';
import {pilotIsBusy,openSections} from './auto-refresh.mjs';
import {app} from './core.mjs';
import {syncPlanning} from './planning.mjs';
// `message` may be a function, read once the races are loaded again (« en liste d'attente »).
export async function refreshAfterSave(message,firstId){invalidateOtherEndurances();await load();if(typeof message==='function')message=message();renderNav();state.drafts={};if(firstId){state.events.sort((a,b)=>a.id===firstId?-1:b.id===firstId?1:0);if(state.page==='home')revealCreatedEvent(state.events.find(e=>e.id===firstId));}if(state.page==='event')renderEvent(message);else if(state.page==='my-entries')renderMyEntries();else if(state.page==='week')renderWeek(message);else if(state.page==='time-attack'&&state.timeAttackPreview)renderTimeAttack();else if(state.page==='crews'&&renderCrewsPage())return;else renderHome(message);}
export async function refresh({background=false}={}){await load({background});if(!['event','my-entries','crews'].includes(state.page))await ensureTimeAttackFresh();if(background&&pilotIsBusy())return false;const sections=background?openSections():[],scroll=background?scrollY:0;renderNav();state.drafts={};if(state.page==='event')renderEvent();else if(state.page==='my-entries')renderMyEntries();else if(state.page==='week')renderWeek();else if(state.page==='time-attack'&&state.timeAttackPreview)renderTimeAttack();else if(state.page==='crews'&&renderCrewsPage(state.crewsFocus,{scroll:false})){}else {await ensureTimeAttackFresh();renderHome();}if(background){for(const [selector,open] of sections)app.querySelector(selector)?.toggleAttribute('open',open);if(state.page==='event')syncPlanning(app);scrollTo(0,scroll);}return true;}
