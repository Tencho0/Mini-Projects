-- Описание за страницата на урока (description остава краткото, за списъка) и бележка под източниците.
ALTER TABLE lessons ADD COLUMN about TEXT NOT NULL DEFAULT '';
ALTER TABLE lessons ADD COLUMN sources_note TEXT NOT NULL DEFAULT '';
