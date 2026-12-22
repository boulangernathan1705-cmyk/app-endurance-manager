-- Unified feedback: additive cut-over foundation. Do not remove legacy tables until the API
-- and retention/withdrawal paths have been switched together. Existing anonymous text stays private.
CREATE TABLE topic_feedback_ratings (
 event_id TEXT NOT NULL,
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 rating REAL NOT NULL CHECK(typeof(rating) IN ('integer','real') AND rating BETWEEN 0.5 AND 5 AND rating*2=CAST(rating*2 AS INTEGER)),
 public INTEGER NOT NULL DEFAULT 1 CHECK(public IN (0,1)),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(event_id,community_id,user_id)
);
CREATE TABLE topic_feedback_messages (
 event_id TEXT NOT NULL,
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
 FOREIGN KEY(event_id,community_id,parent_id) REFERENCES topic_feedback_messages(event_id,community_id,id) ON DELETE CASCADE
);
CREATE INDEX topic_feedback_messages_threads ON topic_feedback_messages(community_id,event_id,parent_id,public,created_at DESC,id);
CREATE INDEX topic_feedback_messages_activity ON topic_feedback_messages(community_id,created_at DESC,event_id);
CREATE INDEX topic_feedback_messages_user ON topic_feedback_messages(user_id);
CREATE INDEX topic_feedback_ratings_user ON topic_feedback_ratings(user_id);
CREATE TABLE topic_feedback_hearts (
 event_id TEXT NOT NULL,
 community_id TEXT NOT NULL,
 message_id TEXT NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 PRIMARY KEY(event_id,community_id,message_id,user_id),
 FOREIGN KEY(event_id,community_id,message_id) REFERENCES topic_feedback_messages(event_id,community_id,id) ON DELETE CASCADE
);
CREATE INDEX topic_feedback_hearts_user ON topic_feedback_hearts(user_id);

-- Durable expiry independent of the legacy eligibility snapshot; no Cron needed for opening.
CREATE TABLE topic_feedback_sessions (
 event_id TEXT NOT NULL,
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL,
 title TEXT NOT NULL,
 opens_at INTEGER NOT NULL,
 rating_ends_at INTEGER NOT NULL,
 reply_ends_at INTEGER NOT NULL,
 archived_count INTEGER,
 archived_sum REAL,
 PRIMARY KEY(event_id,community_id)
);
CREATE INDEX topic_feedback_sessions_expiry ON topic_feedback_sessions(expires_at) WHERE archived_count IS NULL;
