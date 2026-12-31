-- Измислени данни за пробата.
INSERT INTO courses (id, slug, title, price_cents, is_published) VALUES (1, 'proben-a', 'Пробен курс А', 1990, 1), (2, 'proben-b', 'Пробен курс Б', 1990, 1);
INSERT INTO lessons (course_id, slug, position, title, is_free, status, published_at, duration_s, video_key, sources_json) VALUES
 (1, 'a1', 1, 'Безплатен урок', 1, 'published', 1, 600, 'proben-a/01/v1.mp4', '[{"type":"quran","ref":"проба"}]'),
 (1, 'a2', 2, 'Платен урок А', 0, 'published', 1, 600, 'proben-a/02/v1.mp4', '[{"type":"quran","ref":"проба"}]'),
 (1, 'a3', 3, 'Предстоящ урок', 0, 'upcoming', NULL, NULL, NULL, '[]'),
 (2, 'b1', 1, 'Платен урок Б', 0, 'published', 1, 600, 'proben-b/01/v1.mp4', '[{"type":"quran","ref":"проба"}]');
