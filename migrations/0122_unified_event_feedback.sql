-- Unified feedback: additive cut-over foundation. Do not remove legacy tables until the API
-- and retention/withdrawal paths have been switched together. Existing anonymous text stays private.
CREATE TABLE event_feedback_ratings (
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 rating REAL NOT NULL CHECK(typeof(rating) IN ('integer','real') AND rating BETWEEN 0.5 AND 5 AND rating*2=CAST(rating*2 AS INTEGER)),
 public INTEGER NOT NULL DEFAULT 1 CHECK(public IN (0,1)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(event_id,community_id,user_id)
);
CREATE TABLE event_feedback_messages (
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 id TEXT NOT NULL,
 user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
 parent_id TEXT,
 author_name TEXT,
 comment TEXT NOT NULL CHECK(length(comment)<=1000),
 public INTEGER NOT NULL DEFAULT 1 CHECK(public IN (0,1)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 deleted_at INTEGER,
 PRIMARY KEY(event_id,community_id,id),
 FOREIGN KEY(event_id,community_id,parent_id) REFERENCES event_feedback_messages(event_id,community_id,id) ON DELETE CASCADE
);
CREATE INDEX event_feedback_messages_threads ON event_feedback_messages(community_id,event_id,parent_id,public,created_at DESC,id);
CREATE INDEX event_feedback_messages_activity ON event_feedback_messages(community_id,created_at DESC,event_id);
CREATE INDEX event_feedback_messages_user ON event_feedback_messages(user_id);
CREATE INDEX event_feedback_ratings_user ON event_feedback_ratings(user_id);
CREATE TABLE event_feedback_hearts (
 event_id TEXT NOT NULL,
 community_id TEXT NOT NULL,
 message_id TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY(event_id,community_id,message_id,user_id),
 FOREIGN KEY(event_id,community_id,message_id) REFERENCES event_feedback_messages(event_id,community_id,id) ON DELETE CASCADE
);
CREATE INDEX event_feedback_hearts_user ON event_feedback_hearts(user_id);

-- One score per member: most recently updated wins, course wins exact ties.
-- Both original rows remain in the legacy tables; neither historical comment is discarded.
INSERT INTO event_feedback_ratings(event_id,community_id,user_id,rating,public,created_at,updated_at)
WITH candidates AS (
 SELECT event_id,community_id,user_id,rating,public,created_at,updated_at,0 AS priority FROM event_reviews
 UNION ALL
 SELECT event_id,community_id,user_id,rating,1,created_at,updated_at,1 FROM event_stream_reviews
), ranked AS (
 SELECT *,ROW_NUMBER() OVER(PARTITION BY event_id,community_id,user_id ORDER BY updated_at DESC,priority ASC) AS position FROM candidates
)
SELECT event_id,community_id,user_id,rating,public,created_at,updated_at FROM ranked WHERE position=1;

-- Prefix historical IDs so source keys can never collide. Retain even empty parents with replies.
INSERT INTO event_feedback_messages(event_id,community_id,id,user_id,comment,public,created_at,updated_at)
 SELECT r.event_id,r.community_id,'course:'||r.review_key,r.user_id,r.comment,r.public,r.created_at,r.updated_at
 FROM event_reviews r WHERE trim(r.comment)<>'' OR EXISTS(SELECT 1 FROM event_review_replies p WHERE p.review_key=r.review_key);
INSERT INTO event_feedback_messages(event_id,community_id,id,user_id,comment,public,created_at,updated_at)
 SELECT event_id,community_id,'stream:'||review_key,user_id,comment,1,created_at,updated_at
 FROM event_stream_reviews WHERE trim(comment)<>'';
INSERT INTO event_feedback_messages(event_id,community_id,id,user_id,parent_id,author_name,comment,public,created_at,updated_at)
 SELECT r.event_id,r.community_id,'reply:'||p.id,p.user_id,'course:'||r.review_key,p.author_name,p.comment,r.public,p.created_at,p.updated_at
 FROM event_review_replies p JOIN event_reviews r ON r.review_key=p.review_key;
INSERT INTO event_feedback_hearts(event_id,community_id,message_id,user_id)
 SELECT r.event_id,r.community_id,'course:'||r.review_key,h.user_id
 FROM event_review_hearts h JOIN event_reviews r ON r.review_key=h.review_key
 JOIN event_feedback_messages m ON m.event_id=r.event_id AND m.community_id=r.community_id AND m.id='course:'||r.review_key;
INSERT INTO event_feedback_hearts(event_id,community_id,message_id,user_id)
 SELECT r.event_id,r.community_id,'reply:'||p.id,h.user_id
 FROM event_review_reply_hearts h JOIN event_review_replies p ON p.id=h.reply_id JOIN event_reviews r ON r.review_key=p.review_key;
