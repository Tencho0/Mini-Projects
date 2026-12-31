-- Готови дневни бройки. Без тях едно отваряне на „Числа“ би прочело всички събития: при пълен таван до 5,9 милиона
-- реда за 13 месеца, а безплатният план дава 5 милиона на ден за целия сайт. Пълни ги нощната задача.
CREATE TABLE event_counts (
  day        INTEGER NOT NULL,              -- начало на деня в София, Unix секунди (UTC)
  name       TEXT NOT NULL,
  course_id  INTEGER NOT NULL,              -- 0 = началната страница
  source     TEXT NOT NULL,                 -- '' = без източник
  n          INTEGER NOT NULL,
  PRIMARY KEY (day, name, course_id, source)
) WITHOUT ROWID;

-- Само грешките с видеото: малко на брой, а се четат при всяко отваряне на „Днес“ и „Числа“.
CREATE INDEX events_errors ON events(created_at, course_id, lesson_id, app) WHERE name = 'video_error';
