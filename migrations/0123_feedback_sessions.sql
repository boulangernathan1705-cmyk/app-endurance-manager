-- Durable expiry independent of the legacy eligibility snapshot; no Cron needed for opening.
CREATE TABLE event_feedback_sessions (
 event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
 community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL,
 archived_count INTEGER,
 archived_sum REAL,
 PRIMARY KEY(event_id,community_id)
);
CREATE INDEX event_feedback_sessions_expiry ON event_feedback_sessions(expires_at) WHERE archived_count IS NULL;
INSERT INTO event_feedback_sessions(event_id,community_id,expires_at,archived_count,archived_sum)
 SELECT event_id,community_id,opens_at+7776000000,archived_count,archived_sum FROM event_review_sessions;
INSERT INTO event_feedback_sessions(event_id,community_id,expires_at)
 SELECT event_id,community_id,MAX(opens_at)+7776000000 FROM event_stream_reviews GROUP BY event_id,community_id
 ON CONFLICT(event_id,community_id) DO UPDATE SET expires_at=MAX(expires_at,excluded.expires_at),
 archived_count=NULL,archived_sum=NULL;
-- Efficient discovery of live multi-start events including a future last departure.
ALTER TABLE events ADD COLUMN feedback_first_start INTEGER;
UPDATE events SET feedback_first_start=(SELECT MIN(CAST(json_extract(d.value,'$.startsAt') AS INTEGER))
 FROM json_each(events.departures) d WHERE COALESCE(json_extract(d.value,'$.tbd'),0)=0 AND json_extract(d.value,'$.startsAt')>0);
CREATE INDEX events_feedback_first_start ON events(community_id,feedback_first_start);
CREATE TRIGGER events_feedback_start_insert AFTER INSERT ON events BEGIN
 UPDATE events SET feedback_first_start=(SELECT MIN(CAST(json_extract(d.value,'$.startsAt') AS INTEGER))
 FROM json_each(NEW.departures) d WHERE COALESCE(json_extract(d.value,'$.tbd'),0)=0 AND json_extract(d.value,'$.startsAt')>0) WHERE id=NEW.id;
END;
CREATE TRIGGER events_feedback_start_update AFTER UPDATE OF departures ON events BEGIN
 UPDATE events SET feedback_first_start=(SELECT MIN(CAST(json_extract(d.value,'$.startsAt') AS INTEGER))
 FROM json_each(NEW.departures) d WHERE COALESCE(json_extract(d.value,'$.tbd'),0)=0 AND json_extract(d.value,'$.startsAt')>0) WHERE id=NEW.id;
END;
