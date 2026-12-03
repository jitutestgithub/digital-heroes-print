import Stripe from "stripe";

/** Returns null when Stripe isn't configured (dev fake-payment mode, never in production). */
export function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  return key ? new Stripe(key) : null;
}

/** Fake payments exist only for local development without Stripe keys. */
export const fakePaymentsAllowed = () =>
  !process.env.STRIPE_SECRET_KEY && process.env.NODE_ENV !== "production";

export function siteUrl(request?: Request): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    (request ? new URL(request.url).origin : "http://localhost:3000")
  ).replace(/\/$/, "");
}
