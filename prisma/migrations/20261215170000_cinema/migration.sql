-- Кино (podshar cinema, 1.80): каталог, метки троих, любимое, журнал импорта.
-- Только добавляет таблицы, существующие не трогает. Как gym_hall и todo_board:
-- на прод — раньше кода, иначе /cinema отдаст 500. Подробно — docs/CINEMA.md.

-- CreateTable
CREATE TABLE "cinema_titles" (
    "id" TEXT NOT NULL,
    "imdbId" TEXT,
    "tmdbKind" TEXT,
    "tmdbId" INTEGER,
    "letterboxdUri" TEXT,
    "matchKey" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "originalTitle" TEXT,
    "year" INTEGER,
    "names" JSONB,
    "overviews" JSONB,
    "genres" TEXT[],
    "keywords" TEXT[],
    "directors" TEXT[],
    "writers" TEXT[],
    "cast" TEXT[],
    "countries" TEXT[],
    "language" TEXT,
    "runtime" INTEGER,
    "seasons" INTEGER,
    "collection" INTEGER,
    "posterPath" TEXT,
    "imdbRating" DOUBLE PRECISION,
    "imdbVotes" INTEGER,
    "tmdbRating" DOUBLE PRECISION,
    "tmdbVotes" INTEGER,
    "popularity" DOUBLE PRECISION,
    "recs" TEXT[],
    "source" TEXT NOT NULL,
    "enrichedAt" TIMESTAMP(3),
    "tmdbMissing" BOOLEAN NOT NULL DEFAULT false,
    "expandedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cinema_titles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cinema_marks" (
    "userId" TEXT NOT NULL,
    "titleId" TEXT NOT NULL,
    "rating" INTEGER,
    "ratedAt" TIMESTAMP(3),
    "watched" BOOLEAN NOT NULL DEFAULT false,
    "want" BOOLEAN NOT NULL DEFAULT false,
    "reaction" TEXT,
    "reactedAt" TIMESTAMP(3),
    "shows" INTEGER NOT NULL DEFAULT 0,
    "shownAt" TIMESTAMP(3),
    "source" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cinema_marks_pkey" PRIMARY KEY ("userId","titleId")
);

-- CreateTable
CREATE TABLE "cinema_profiles" (
    "userId" TEXT NOT NULL,
    "favoriteMovieId" TEXT,
    "favoriteSeriesId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cinema_profiles_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "cinema_imports" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "rows" INTEGER NOT NULL DEFAULT 0,
    "saved" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "cinema_imports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cinema_titles_imdbId_key" ON "cinema_titles"("imdbId");

-- CreateIndex
CREATE UNIQUE INDEX "cinema_titles_letterboxdUri_key" ON "cinema_titles"("letterboxdUri");

-- CreateIndex
CREATE INDEX "cinema_titles_matchKey_idx" ON "cinema_titles"("matchKey");

-- CreateIndex
CREATE INDEX "cinema_titles_enrichedAt_idx" ON "cinema_titles"("enrichedAt");

-- CreateIndex
CREATE UNIQUE INDEX "cinema_titles_tmdbKind_tmdbId_key" ON "cinema_titles"("tmdbKind", "tmdbId");

-- CreateIndex
CREATE INDEX "cinema_marks_titleId_idx" ON "cinema_marks"("titleId");

-- CreateIndex
CREATE INDEX "cinema_imports_userId_createdAt_idx" ON "cinema_imports"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "cinema_marks" ADD CONSTRAINT "cinema_marks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cinema_marks" ADD CONSTRAINT "cinema_marks_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "cinema_titles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cinema_profiles" ADD CONSTRAINT "cinema_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cinema_profiles" ADD CONSTRAINT "cinema_profiles_favoriteMovieId_fkey" FOREIGN KEY ("favoriteMovieId") REFERENCES "cinema_titles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cinema_profiles" ADD CONSTRAINT "cinema_profiles_favoriteSeriesId_fkey" FOREIGN KEY ("favoriteSeriesId") REFERENCES "cinema_titles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cinema_imports" ADD CONSTRAINT "cinema_imports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

