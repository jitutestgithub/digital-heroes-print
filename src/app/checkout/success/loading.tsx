/**
 * Shown right after Stripe sends the customer back, while the server confirms the payment
 * and creates the order. Tells them clearly that it worked and what is happening.
 */
export default function Loading() {
  return (
    <div className="mx-auto max-w-xl px-4 py-14 text-center sm:py-20" role="status" aria-live="polite">
      <span aria-hidden className="mx-auto block h-16 w-16 animate-spin rounded-full border-4 border-accent/20 border-t-accent" />
      <p className="mt-6 font-mono text-xs tracking-widest text-accent">PAYMENT RECEIVED</p>
      <h1 className="mt-2 text-balance font-display text-3xl font-bold sm:text-4xl">Setting up your order…</h1>
      <p className="mt-3 text-muted">
        Thank you. We are confirming your payment and preparing your proof. This takes a few seconds, so please
        don&apos;t close or refresh this page.
      </p>
    </div>
  );
}
