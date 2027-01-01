-- Нови събития: до кой раздел стига човек, кой въпрос отваря, вход и форма за поръчка. SQLite не сменя CHECK, затова таблицата се прави наново.
CREATE TABLE events_new (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL CHECK (name IN ('page_viewed','free_started','free_progress','free_completed','price_seen','order_clicked',
              'video_error','section_seen','faq_opened','login_seen','order_form_seen')),
  view_id     TEXT NOT NULL,
  course_id   INTEGER,                      -- NULL = началната страница или входът
  source      TEXT,
  app         TEXT NOT NULL,
  lesson_id   INTEGER,
  pct         INTEGER NOT NULL DEFAULT 0,
  code        TEXT,                         -- грешка на видеото, раздел или въпрос
  created_at  INTEGER NOT NULL
);
INSERT INTO events_new SELECT id, name, view_id, course_id, source, app, lesson_id, pct, code, created_at FROM events;
DROP TABLE events;
ALTER TABLE events_new RENAME TO events;
CREATE INDEX events_created ON events(created_at);
-- Веднъж за едно отваряне. Разделите и въпросите са по веднъж всеки, а грешката на видеото е една, каквато и да е.
CREATE UNIQUE INDEX events_once ON events(view_id, name, pct, (CASE WHEN name IN ('section_seen','faq_opened') THEN code ELSE '' END));
CREATE INDEX events_errors ON events(created_at, course_id, lesson_id, app) WHERE name = 'video_error';
