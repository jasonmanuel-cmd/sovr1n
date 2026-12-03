-- Apply to an isolated Neon preview database first. Do not roll back by dropping stored leads.
CREATE TABLE IF NOT EXISTS city_requests (
  state char(2) NOT NULL CHECK (state ~ '^[A-Z]{2}$'),
  city varchar(80) NOT NULL CHECK (char_length(city) >= 2),
  city_key varchar(80) NOT NULL CHECK (char_length(city_key) >= 2),
  email varchar(254) NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (state, city_key, email)
);