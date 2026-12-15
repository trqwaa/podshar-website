-- Кино: оценки сезонов. Общая оценка сериала — среднее по сезонам, поэтому
-- rating становится дробным. Таблица ещё не на проде, тип меняется без потерь.

-- AlterTable
ALTER TABLE "cinema_marks" ALTER COLUMN "rating" SET DATA TYPE DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "cinema_season_marks" (
    "userId" TEXT NOT NULL,
    "titleId" TEXT NOT NULL,
    "season" INTEGER NOT NULL,
    "rating" INTEGER NOT NULL,
    "ratedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cinema_season_marks_pkey" PRIMARY KEY ("userId","titleId","season")
);

-- AddForeignKey
ALTER TABLE "cinema_season_marks" ADD CONSTRAINT "cinema_season_marks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cinema_season_marks" ADD CONSTRAINT "cinema_season_marks_titleId_fkey" FOREIGN KEY ("titleId") REFERENCES "cinema_titles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

