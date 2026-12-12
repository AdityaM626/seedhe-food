BEGIN;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('CUSTOMER', 'CANTEEN_ADMIN', 'SUPER_ADMIN');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'CUSTOMER',
    "canteenId" TEXT,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Canteen" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,

    CONSTRAINT "Canteen_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_canteenId_idx" ON "User"("canteenId");

-- CreateIndex
CREATE UNIQUE INDEX "Canteen_slug_key" ON "Canteen"("slug");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_canteenId_fkey" FOREIGN KEY ("canteenId") REFERENCES "Canteen"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Require a canteen assignment only for canteen administrators.
ALTER TABLE "User" ADD CONSTRAINT "User_canteen_role_check" CHECK (
    ("role" = 'CANTEEN_ADMIN') = ("canteenId" IS NOT NULL)
);

COMMIT;
