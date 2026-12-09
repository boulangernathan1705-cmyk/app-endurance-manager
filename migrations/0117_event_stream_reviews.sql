-- « Avis sur le stream »: any member except the streamer rates a stream (a « stream » event, or a race a crew streamed).
-- Kept apart from the pilots' reviews: never mixed in one average. Rows carry their own opening time for the 90-day purge.
CREATE TABLE event_stream_reviews (
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 rating REAL NOT NULL CHECK(typeof(rating) IN ('integer','real') AND rating BETWEEN 0.5 AND 5 AND rating*2=CAST(rating*2 AS INTEGER)),
 comment TEXT NOT NULL DEFAULT '' CHECK(length(comment)<=1000),
 review_key TEXT NOT NULL UNIQUE,
 opens_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 PRIMARY KEY(event_id,community_id,user_id)
);
CREATE INDEX event_stream_reviews_list ON event_stream_reviews(event_id,community_id,created_at);
CREATE INDEX event_stream_reviews_expiry ON event_stream_reviews(opens_at);
