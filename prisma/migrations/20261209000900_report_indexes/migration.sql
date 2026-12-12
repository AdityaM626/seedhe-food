BEGIN;

-- CreateIndex
CREATE INDEX "Order_createdAt_canteenId_idx" ON "Order"("createdAt", "canteenId");

-- CreateIndex
CREATE INDEX "Order_paymentMethod_paymentStatus_paidAt_idx" ON "Order"("paymentMethod", "paymentStatus", "paidAt");

-- CreateIndex
CREATE INDEX "OrderStatusEvent_status_createdAt_idx" ON "OrderStatusEvent"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentCapture_capturedAt_idx" ON "PaymentCapture"("capturedAt");

-- CreateIndex
CREATE INDEX "Refund_status_completedAt_idx" ON "Refund"("status", "completedAt");

COMMIT;
