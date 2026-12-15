-- Кино: трейлер и широкий кадр для ленты. Только ключ YouTube и путь TMDB —
-- видео и картинки в базу не попадают. Только добавляет две колонки.
ALTER TABLE "cinema_titles" ADD COLUMN "backdropPath" TEXT;
ALTER TABLE "cinema_titles" ADD COLUMN "trailer" TEXT;
