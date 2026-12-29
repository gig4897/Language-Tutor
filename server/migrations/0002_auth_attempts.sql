-- Password attempts that have not been followed by a success, per account (or per sign-in
-- email). Lets the server refuse further tries for a while after too many in a row, whatever
-- address they come from, and keeps that state across restarts and processes.
--
-- Keys are opaque: 'signin:<sha256 of the email>' and 'pw:<user id>'. No typed email is stored.

CREATE TABLE auth_attempts (
  key          text        PRIMARY KEY,
  attempts     integer     NOT NULL DEFAULT 0,
  window_start timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz
);
