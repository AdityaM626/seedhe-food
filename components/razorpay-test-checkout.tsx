"use client";

import Script from "next/script";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Confirmation = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type Options = { key: string; order_id: string; name: string; amount: number; currency: "INR"; handler: (result: Confirmation) => void };
type CheckoutWindow = Window & { Razorpay?: new (options: Options) => { open(): void } };

export function RazorpayTestCheckout({ gatewayKey, gatewayOrderId, paise, verify }: {
  gatewayKey: string;
  gatewayOrderId: string;
  paise: number;
  verify: (confirmation: Confirmation) => Promise<string>;
}) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  function open() {
    const Gateway = (window as CheckoutWindow).Razorpay;
    if (!Gateway) return;
    const checkout = new Gateway({
      key: gatewayKey, order_id: gatewayOrderId, amount: paise, currency: "INR", name: "SeedheFood Test",
      async handler(confirmation) {
        try {
          const result = await verify(confirmation);
          setMessage(result === "invalid" ? "Payment confirmation did not match this order." : "Checking payment status.");
          router.refresh();
        } catch {
          setMessage("Could not check payment status. Refresh this order to try again.");
        }
      },
    });
    checkout.open();
  }

  return (
    <div className="space-y-2">
      <Script src="https://checkout.razorpay.com/v1/checkout.js" onReady={() => setReady(true)} onError={() => setMessage("Could not load Razorpay Test Checkout.")} />
      <button type="button" disabled={!ready} onClick={open} className="cursor-pointer rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50">
        Open Razorpay Test Checkout
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
