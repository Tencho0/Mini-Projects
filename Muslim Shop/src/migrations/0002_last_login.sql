-- Кога човекът е влязъл последно: за срока на пазене на акаунти без покупка и за проверка при „не съм бил аз“.
ALTER TABLE customers ADD COLUMN last_login_at INTEGER;
