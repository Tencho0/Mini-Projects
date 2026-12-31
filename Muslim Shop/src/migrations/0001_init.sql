-- Всички времена са Unix секунди (UTC). Всички суми са в евроцентове.
CREATE TABLE courses (
  id              INTEGER PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  subtitle        TEXT NOT NULL DEFAULT '',   -- „От Адем до Юсуф“; кратко име в пътя към страницата
  description     TEXT NOT NULL DEFAULT '',
  price_cents     INTEGER NOT NULL CHECK (price_cents > 0),
  is_published    INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0,1)),
  sales_open      INTEGER NOT NULL DEFAULT 0 CHECK (sales_open IN (0,1)),
  sales_opened_at INTEGER,                  -- първо отваряне; най-ранно начало на измерването
  complete_due    INTEGER,                  -- обещана дата за последния урок
  booklet_key     TEXT                      -- NULL = предстояща книжка
);

CREATE TABLE lessons (
  id            INTEGER PRIMARY KEY,
  course_id     INTEGER NOT NULL REFERENCES courses(id),
  slug          TEXT NOT NULL CHECK (slug <> 'zayavka'), -- запазен адрес
  position      INTEGER NOT NULL,
  title         TEXT NOT NULL,              -- „Адем (мир на него)“; скобите се показват по-дребно
  subtitle      TEXT NOT NULL DEFAULT '',   -- „Първият човек“
  description   TEXT NOT NULL DEFAULT '',
  transcript    TEXT NOT NULL DEFAULT '',   -- преразказ към безплатния урок
  sources_json  TEXT NOT NULL DEFAULT '[]', -- [{"type":"quran|hadith|tafsir","ref":"…","note":"…"}]
  is_free       INTEGER NOT NULL DEFAULT 0 CHECK (is_free IN (0,1)),
  status        TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming','published')),
  due_at        INTEGER,                    -- обещан срок
  published_at  INTEGER,
  notified_at   INTEGER,                    -- кога е писано на купилите
  duration_s    INTEGER,
  video_key     TEXT,
  UNIQUE (course_id, position),
  UNIQUE (course_id, slug),
  CHECK (status = 'upcoming' OR
         (video_key IS NOT NULL AND published_at IS NOT NULL
          AND duration_s IS NOT NULL AND duration_s > 0
          AND json_array_length(sources_json) > 0))
);

CREATE TABLE customers (                    -- потребителски профил; паролата е само във Firebase
  id            INTEGER PRIMARY KEY,
  firebase_uid  TEXT UNIQUE,                -- NULL = чака първи вход с този имейл
  email         TEXT NOT NULL UNIQUE,       -- потвърден имейл, с малки букви
  created_at    INTEGER NOT NULL
);

CREATE TABLE orders (
  id               INTEGER PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE CHECK (length(code) = 6),
  course_id        INTEGER NOT NULL REFERENCES courses(id),
  customer_id      INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  payer_name       TEXT,                    -- NULL след изтичане на срока за пазене
  amount_cents     INTEGER NOT NULL,        -- цената в момента на заявката
  status           TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN
    ('awaiting_payment','paid','cancelled','refunded')),
  terms_version    TEXT NOT NULL,
  consents_json    TEXT NOT NULL,           -- кои отметки и с кой текст
  payment_method   TEXT,                    -- 'bank'; по-късно 'stripe'
  payment_ref      TEXT UNIQUE,             -- номер на превода или на плащането
  paid_cents       INTEGER,
  paid_at          INTEGER,
  refunded_cents   INTEGER,
  refunded_at      INTEGER,
  refunded_by      TEXT,
  is_test          INTEGER NOT NULL DEFAULT 0 CHECK (is_test IN (0,1)),
  admin_note       TEXT,
  created_at       INTEGER NOT NULL,        -- и момент на съгласията
  expires_at       INTEGER NOT NULL,        -- created_at + 14 дни
  cancelled_at     INTEGER,
  CHECK (status NOT IN ('paid','refunded') OR (paid_at IS NOT NULL AND paid_cents IS NOT NULL)),
  CHECK (status <> 'refunded' OR (refunded_at IS NOT NULL AND refunded_cents IS NOT NULL
                                  AND refunded_by IS NOT NULL))
);
CREATE INDEX orders_status ON orders(status, created_at);
-- Най-много една чакаща заявка за човек и курс.
CREATE UNIQUE INDEX orders_one_waiting
  ON orders(customer_id, course_id) WHERE status = 'awaiting_payment';

CREATE TABLE entitlements (                 -- право на достъп до един курс
  id             INTEGER PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  course_id      INTEGER NOT NULL REFERENCES courses(id),
  origin         TEXT NOT NULL CHECK (origin IN ('manual','automatic')),
  order_id       INTEGER REFERENCES orders(id), -- NULL при достъп без покупка
  reason         TEXT NOT NULL,
  granted_by     TEXT NOT NULL,             -- имейл на администратора или 'system'
  granted_at     INTEGER NOT NULL,
  revoked_by     TEXT,
  revoked_at     INTEGER,
  revoke_reason  TEXT
);
-- Най-много едно активно право за човек и курс; историята остава.
CREATE UNIQUE INDEX entitlements_active
  ON entitlements(customer_id, course_id) WHERE revoked_at IS NULL;

CREATE TABLE sessions (
  id_hash      TEXT PRIMARY KEY,            -- SHA-256 на бисквитката
  customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  is_admin     INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0,1)),
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);
CREATE INDEX sessions_customer ON sessions(customer_id);

CREATE TABLE progress (
  customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  lesson_id    INTEGER NOT NULL REFERENCES lessons(id),
  position_s   INTEGER NOT NULL,            -- откъде да продължи
  furthest_s   INTEGER NOT NULL,            -- най-далечно достигнато
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (customer_id, lesson_id)
) WITHOUT ROWID;

CREATE TABLE withdrawals (                  -- искания за отказ от договора
  id           INTEGER PRIMARY KEY,
  order_code   TEXT NOT NULL,
  name         TEXT,                        -- NULL след изтриване на личните данни
  email        TEXT,
  created_at   INTEGER NOT NULL,
  handled_at   INTEGER
);

CREATE TABLE events (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL CHECK (name IN ('page_viewed','free_started','free_progress',
              'free_completed','price_seen','order_clicked','video_error')),
  view_id     TEXT NOT NULL,
  course_id   INTEGER,                      -- NULL = началната страница
  source      TEXT,
  app         TEXT NOT NULL,
  lesson_id   INTEGER,
  pct         INTEGER NOT NULL DEFAULT 0,
  code        TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX events_created ON events(created_at);
-- Всяко събитие се брои веднъж за едно отваряне (INSERT OR IGNORE).
CREATE UNIQUE INDEX events_once ON events(view_id, name, pct);

-- Колко опита за запис на събитие има за деня (дни от 1970 г., UTC). Пази дневните записи в D1.
CREATE TABLE event_days (
  day       INTEGER PRIMARY KEY,
  attempts  INTEGER NOT NULL
);
