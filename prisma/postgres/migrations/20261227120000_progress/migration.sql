-- CreateEnum
CREATE TYPE "MeasurementMetric" AS ENUM ('WEIGHT', 'WAIST', 'HIPS', 'CHEST', 'BODY_FAT');

-- CreateEnum
CREATE TYPE "MeasurementSource" AS ENUM ('CLIENT', 'TRAINER');

-- CreateTable
CREATE TABLE "Measurement" (
    "id" TEXT NOT NULL,
    "clientProfileId" TEXT NOT NULL,
    "metric" "MeasurementMetric" NOT NULL,
    "date" TEXT NOT NULL,
    "valueTenths" INTEGER NOT NULL,
    "recordedBy" "MeasurementSource" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Measurement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Measurement_clientProfileId_metric_date_key" ON "Measurement"("clientProfileId", "metric", "date");

-- AddForeignKey
ALTER TABLE "Measurement" ADD CONSTRAINT "Measurement_clientProfileId_fkey" FOREIGN KEY ("clientProfileId") REFERENCES "ClientProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

