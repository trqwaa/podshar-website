-- Кино: несколько трейлеров вместо одного — ролик бывает запрещён к показу
-- на чужих сайтах или в стране, и плеер пробует следующий. Таблица ещё не на
-- проде: старая колонка уходит, ключи заново дотягиваются из TMDB.
ALTER TABLE "cinema_titles" ADD COLUMN "trailers" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "cinema_titles" DROP COLUMN "trailer";
