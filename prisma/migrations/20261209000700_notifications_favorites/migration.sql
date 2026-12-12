BEGIN;

-- CreateEnum
CREATE TYPE "DeliveryChannel" AS ENUM ('EMAIL', 'PUSH');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('QUEUED', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "notificationEmail" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CustomerNotification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(3),

    CONSTRAINT "CustomerNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationDelivery" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "channel" "DeliveryChannel" NOT NULL,
    "destinationKey" TEXT NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimToken" TEXT,
    "claimUntil" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),

    CONSTRAINT "NotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Favorite" (
    "userId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Favorite_pkey" PRIMARY KEY ("userId","menuItemId")
);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerNotification_eventKey_key" ON "CustomerNotification"("eventKey");

-- CreateIndex
CREATE INDEX "CustomerNotification_userId_createdAt_idx" ON "CustomerNotification"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationDelivery_status_dueAt_idx" ON "NotificationDelivery"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationDelivery_notificationId_channel_destinationKey_key" ON "NotificationDelivery"("notificationId", "channel", "destinationKey");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_token_key" ON "PushSubscription"("token");

-- CreateIndex
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

-- AddForeignKey
ALTER TABLE "CustomerNotification" ADD CONSTRAINT "CustomerNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerNotification" ADD CONSTRAINT "CustomerNotification_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDelivery" ADD CONSTRAINT "NotificationDelivery_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "CustomerNotification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION seedhefood_notify(order_id text, event_key text, message text)
RETURNS void LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  owner_id text;
  event_id text;
BEGIN
  SELECT "customerId" INTO owner_id FROM "Order" WHERE "id" = order_id;
  INSERT INTO "CustomerNotification" ("id", "userId", "orderId", "eventKey", "title")
    VALUES (gen_random_uuid()::text, owner_id, order_id, event_key, message)
    ON CONFLICT ("eventKey") DO NOTHING RETURNING "id" INTO event_id;
  IF event_id IS NULL THEN RETURN; END IF;

  INSERT INTO "NotificationDelivery" ("id", "notificationId", "channel", "destinationKey")
    SELECT gen_random_uuid()::text, event_id, 'EMAIL', "id" FROM "User"
    WHERE "id" = owner_id AND "notificationEmail";

  INSERT INTO "NotificationDelivery" ("id", "notificationId", "channel", "destinationKey")
    SELECT gen_random_uuid()::text, event_id, 'PUSH', "id" FROM "PushSubscription" WHERE "userId" = owner_id;
END;
$$;

CREATE FUNCTION seedhefood_order_notification()
RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  PERFORM seedhefood_notify(NEW."orderId", 'status:' || NEW."id", CASE NEW."status"
    WHEN 'AWAITING_PAYMENT' THEN 'Your order is awaiting payment'
    WHEN 'PENDING_APPROVAL' THEN 'Your order is awaiting canteen approval'
    WHEN 'CONFIRMED' THEN 'The canteen confirmed your order'
    WHEN 'PREPARING' THEN 'Your order is being prepared'
    WHEN 'READY' THEN 'Your order is ready for pickup'
    WHEN 'COLLECTED' THEN 'Your order was collected'
    WHEN 'CANCELLED' THEN 'Your order was cancelled'
    WHEN 'REJECTED' THEN 'The canteen rejected your order'
    WHEN 'EXPIRED' THEN 'Your payment window expired'
    WHEN 'UNCOLLECTED' THEN 'Your order was marked uncollected'
    ELSE 'Your order was updated'
  END);
  RETURN NEW;
END;
$$;

CREATE FUNCTION seedhefood_receipt_notification()
RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW."paymentStatus" = 'PAID' AND OLD."paymentStatus" IS DISTINCT FROM NEW."paymentStatus" THEN
    PERFORM seedhefood_notify(NEW."id", 'receipt:' || NEW."id", 'Your payment receipt is available');
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION seedhefood_refund_notification()
RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE
  order_id text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."status" IS NOT DISTINCT FROM NEW."status" THEN RETURN NEW; END IF;
  END IF;
  SELECT "orderId" INTO order_id FROM "PaymentCapture" WHERE "id" = NEW."captureId";
  PERFORM seedhefood_notify(order_id, 'refund:' || NEW."id" || ':' || NEW."status"::text,
    CASE NEW."status"
      WHEN 'QUEUED' THEN 'Your refund is queued'
      WHEN 'PROCESSING' THEN 'Your refund is processing'
      WHEN 'PROCESSED' THEN 'Your refund was processed'
      WHEN 'FAILED' THEN 'Your refund needs staff review'
    END);
  RETURN NEW;
END;
$$;

CREATE TRIGGER order_notification AFTER INSERT ON "OrderStatusEvent"
  FOR EACH ROW EXECUTE FUNCTION seedhefood_order_notification();
CREATE TRIGGER receipt_notification AFTER UPDATE OF "paymentStatus" ON "Order"
  FOR EACH ROW EXECUTE FUNCTION seedhefood_receipt_notification();
CREATE TRIGGER refund_notification AFTER INSERT OR UPDATE OF "status" ON "Refund"
  FOR EACH ROW EXECUTE FUNCTION seedhefood_refund_notification();

COMMIT;
