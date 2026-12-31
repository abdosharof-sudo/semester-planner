CREATE TABLE semester (
  id integer PRIMARY KEY CHECK (id = 1),
  version integer NOT NULL,
  data text NOT NULL
);
