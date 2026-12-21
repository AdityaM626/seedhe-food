ALTER TABLE "Order" ADD COLUMN "pickupAt" TIMESTAMPTZ(3);
CREATE INDEX "Order_canteenId_pickupAt_idx" ON "Order" ("canteenId", "pickupAt");
