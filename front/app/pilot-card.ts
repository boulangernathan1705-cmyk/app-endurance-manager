import type {Registration} from '../types.ts';
import {state,esc,logo,carLabel,communityTag,pilotNameTip} from './core.ts';
import {initials,reviewAvatarUrl,roleTextStyle} from '../discord-display-identity.ts';

// How a pilot is shown on a race and on « Équipages » (Nathan 2026-12-22): his Discord photo (else his initials),
// his name in the colour of his Discord role, then one line per category with the cars he wants.
export function pilotName(reg: Registration,{tag=true}={}){
  const photo=reviewAvatarUrl(reg,state.user!);
  return `<span class="pilot-id"><span class="pilot-avatar" aria-hidden="true">${esc(initials(reg.name))}${photo?`<img src="${esc(photo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:''}</span>${tag?communityTag(reg):''}<strong class="pilot-id-name" ${pilotNameTip(reg)}${roleTextStyle(reg)}>${esc(reg.name)}</strong></span>`;
}

// The entries of a list pilot by pilot: one in several categories shows once.
export function byPilot(regs: Registration[]): Registration[][]{
  const pilots=new Map<string, Registration[]>();
  for(const reg of regs){
    const key=reg.participantId||`name:${String(reg.name).toLowerCase()}`;
    pilots.set(key,[...(pilots.get(key)||[]),reg]);
  }
  return [...pilots.values()];
}

// The categories of a pilot with the logo and short name of his cars. Those without a wanted car share the last line.
export function pilotCars(regs: Registration[],game?: 'lmu'|'iracing'){
  const cars=(reg: Registration)=>reg.carAny?[]:reg.cars?.length?reg.cars:reg.car?[reg.car]:[];
  const line=(items: Registration[],content: string)=>`<div class="pilot-cars"><span class="pilot-cars-categories">${items.map(reg=>`<span title="${esc(reg.category)}">${logo(reg.category,game,reg.category)}</span>`).join('')}</span><span class="pilot-cars-list">${content}</span></div>`;
  const any=regs.filter(reg=>!cars(reg).length);
  return regs.filter(reg=>cars(reg).length).map(reg=>line([reg],cars(reg).map(car=>`<span class="pilot-cars-item">${carLabel(car,'')}</span>`).join(''))).join('')
    +(any.length?line(any,'<span class="pilot-any-car">Peu importe la voiture</span>'):'');
}

// Wished teammate and comment, in small. The same words on several categories are written once.
export function pilotNote(regs: Registration[]){
  const once=(values: (string|undefined)[])=>[...new Set(values.filter(Boolean))];
  const parts=[...once(regs.map(reg=>reg.preferredPilot)).map(name=>`Avec ${name}`),...once(regs.map(reg=>reg.comment)).map(comment=>`« ${comment} »`)];
  return parts.length?`<p class="pilot-note">${esc(parts.join(' · '))}</p>`:'';
}

// A photo that no longer exists on Discord: his initials stay.
if(typeof document!=='undefined')document.addEventListener('error',event=>{if(event.target?.matches?.('.pilot-avatar img'))event.target.remove();},true);
