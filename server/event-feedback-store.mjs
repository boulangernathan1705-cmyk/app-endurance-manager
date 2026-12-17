import {fail} from './core.mjs';
import {REVIEW_WINDOW, REVIEW_REPLY_WINDOW, REVIEW_RETENTION, reviewOpensAt, validateReview} from './review-rules.mjs';
import {streamEventEnd} from './stream-reviews.mjs';
import {isStream} from '../shared/stream.mjs';

const parse=(value)=>{try{return typeof value==='string'?JSON.parse(value):value;}catch{return null;}};
const startsOf=event=>{
  const departures=parse(event.departures);
  return Array.isArray(departures)?departures.filter(d=>d&&!d.tbd&&Number.isFinite(d.startsAt)&&d.startsAt>0).map(d=>d.startsAt):[];
};

// First real dated start opens feedback; end-based deadlines remain separate from the opening.
// Existing end-of-race reminder logic must continue to use reviewOpensAt, not this opening.
export function feedbackTiming(event){
  const starts=startsOf(event);
  if(!starts.length)return null;
  const opensAt=Math.min(...starts);
  const oldEnd=isStream(event)?streamEventEnd(event):reviewOpensAt(event);
  const duration=Number(event.duration_minutes)||Number(event.duration_hours)*60;
  const last=Math.max(...starts);
  const fallback=last+(Number.isFinite(duration)&&duration>0?duration*60000:0);
  const end=Math.max(last,oldEnd??fallback);
  return {opensAt,ratingEndsAt:end+REVIEW_WINDOW,replyEndsAt:end+REVIEW_REPLY_WINDOW,discussionEndsAt:end+REVIEW_RETENTION};
}

export function feedbackText(input){
  if(typeof input?.comment!=='string')fail(400,'Écris un commentaire.');
  const value=input.comment.trim();
  if(!value||[...value].length>1000)fail(400,'Le commentaire doit contenir entre 1 et 1000 caractères.');
  return value;
}

// All store operations require a caller-authorized event/community scope.
// Authorization, time windows, rate limiting, privacy and legacy withdrawal are API responsibilities.
export async function saveFeedbackRating(env,scope,userId,input,at=Date.now()){
  const {rating}=validateReview({rating:input?.rating});
  await env.DB.prepare(`INSERT INTO event_feedback_ratings(event_id,community_id,user_id,rating,public,created_at,updated_at)
    VALUES(?,?,?,?,1,?,?) ON CONFLICT(event_id,community_id,user_id) DO UPDATE SET rating=excluded.rating,public=1,updated_at=excluded.updated_at`)
    .bind(scope.eventId,scope.communityId,userId,rating,at,at).run();
}

export async function addFeedbackMessage(env,scope,{id,userId,parentId=null,input},at=Date.now()){
  const comment=feedbackText(input), args=[scope.eventId,scope.communityId];
  if(parentId){
    const parent=await env.DB.prepare('SELECT id FROM event_feedback_messages WHERE event_id=? AND community_id=? AND id=? AND public=1 AND deleted_at IS NULL').bind(...args,parentId).first();
    if(!parent)fail(404,'Commentaire introuvable.');
  }
  await env.DB.prepare(`INSERT INTO event_feedback_messages(event_id,community_id,id,user_id,parent_id,comment,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?)`).bind(...args,id,userId,parentId,comment,at,at).run();
  return id;
}
