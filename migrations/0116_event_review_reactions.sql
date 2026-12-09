-- One heart per member and public message. Targets cascade on deletion / expiry.
CREATE TABLE event_review_hearts (
  review_key TEXT NOT NULL REFERENCES event_reviews(review_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(review_key,user_id)
);
CREATE TABLE event_review_reply_hearts (
  reply_id TEXT NOT NULL REFERENCES event_review_replies(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(reply_id,user_id)
);
CREATE INDEX idx_event_review_hearts_user ON event_review_hearts(user_id);
CREATE INDEX idx_event_review_reply_hearts_user ON event_review_reply_hearts(user_id);
CREATE TRIGGER event_review_hearts_clear AFTER UPDATE OF comment,public ON event_reviews
WHEN trim(NEW.comment)='' OR NEW.public=0
BEGIN
  DELETE FROM event_review_hearts WHERE review_key=NEW.review_key;
END;
