-- CreateTable
CREATE TABLE "Exercise" (
    "id" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sets" INTEGER,
    "reps" TEXT,
    "notes" TEXT,
    "videoId" TEXT,
    "videoTitle" TEXT,
    "videoAuthor" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Exercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Food" (
    "id" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "serving" TEXT NOT NULL,
    "calories" INTEGER,
    "proteinG" DOUBLE PRECISION,
    "carbsG" DOUBLE PRECISION,
    "fatG" DOUBLE PRECISION,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Food_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Template" (
    "id" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TemplateItem" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "SessionItemKind" NOT NULL,
    "exerciseId" TEXT,
    "foodId" TEXT,
    "note" TEXT,
    "details" TEXT,

    CONSTRAINT "TemplateItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Exercise_trainerId_name_idx" ON "Exercise"("trainerId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Exercise_id_trainerId_key" ON "Exercise"("id", "trainerId");

-- CreateIndex
CREATE INDEX "Food_trainerId_name_idx" ON "Food"("trainerId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Food_id_trainerId_key" ON "Food"("id", "trainerId");

-- CreateIndex
CREATE INDEX "Template_trainerId_name_idx" ON "Template"("trainerId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Template_id_trainerId_key" ON "Template"("id", "trainerId");

-- CreateIndex
CREATE INDEX "TemplateItem_exerciseId_idx" ON "TemplateItem"("exerciseId");

-- CreateIndex
CREATE INDEX "TemplateItem_foodId_idx" ON "TemplateItem"("foodId");

-- CreateIndex
CREATE UNIQUE INDEX "TemplateItem_templateId_position_key" ON "TemplateItem"("templateId", "position");

-- AddForeignKey
ALTER TABLE "Exercise" ADD CONSTRAINT "Exercise_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "TrainerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Food" ADD CONSTRAINT "Food_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "TrainerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Template" ADD CONSTRAINT "Template_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "TrainerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateItem" ADD CONSTRAINT "TemplateItem_templateId_trainerId_fkey" FOREIGN KEY ("templateId", "trainerId") REFERENCES "Template"("id", "trainerId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TemplateItem" ADD CONSTRAINT "TemplateItem_exerciseId_trainerId_fkey" FOREIGN KEY ("exerciseId", "trainerId") REFERENCES "Exercise"("id", "trainerId") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- AddForeignKey
ALTER TABLE "TemplateItem" ADD CONSTRAINT "TemplateItem_foodId_trainerId_fkey" FOREIGN KEY ("foodId", "trainerId") REFERENCES "Food"("id", "trainerId") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;


-- The two library foreign keys above are deferred by hand (Prisma cannot express it). Postgres
-- otherwise checks them as soon as a trainer's cascade removes the entries, before the same
-- cascade has removed the templates that use them.
