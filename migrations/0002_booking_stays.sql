CREATE TABLE booking_stays (
  stay_id TEXT PRIMARY KEY REFERENCES stays(id) ON DELETE CASCADE,
  booking_id TEXT NOT NULL REFERENCES stays(id) ON DELETE RESTRICT
);

CREATE INDEX booking_stays_booking_id_idx ON booking_stays(booking_id);
