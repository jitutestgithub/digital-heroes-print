export const PIPELINE = ["quote", "order", "artwork", "proof", "production", "completed"] as const;
export type OrderStatus = (typeof PIPELINE)[number];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  quote: "Quote",
  order: "Order placed",
  artwork: "Artwork",
  proof: "Proof",
  production: "In production",
  completed: "Completed",
};

/** What the customer should do / expect at each stage. */
export const STATUS_HINT: Record<OrderStatus, string> = {
  quote: "We’re preparing your quote.",
  order: "Order received.",
  artwork: "Our team is preparing your proof.",
  proof: "Your proof is ready — review and approve it.",
  production: "Approved and in production.",
  completed: "Finished and shipped.",
};

export const STATUS_STYLE: Record<OrderStatus, string> = {
  quote: "bg-paper2 text-muted",
  order: "bg-paper2 text-ink",
  artwork: "bg-warm/20 text-[#8a5412]",
  proof: "bg-warm/30 text-[#7a4510]",
  production: "bg-accent/15 text-accent",
  completed: "bg-accent text-white",
};

export const PROOF_LABEL: Record<string, string> = {
  pending: "Awaiting your approval",
  approved: "Approved",
  changes_requested: "Changes requested",
  superseded: "Superseded",
};

/**
 * Moves ADMINS may make by hand. Two transitions are deliberately absent:
 *  - artwork → proof   happens only by uploading a proof (so a proof always exists in `proof`)
 *  - proof   → production happens only when the CUSTOMER approves (staff can't approve for them)
 */
export const ADMIN_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  quote: ["order"],
  order: ["artwork"],
  artwork: [],
  proof: ["artwork"],       // pull a proof back for rework
  production: ["completed"],
  completed: [],
};

export const canAdminTransition = (from: OrderStatus, to: OrderStatus) =>
  ADMIN_TRANSITIONS[from].includes(to);

export type ProductionFlag = { label: string; tone: "ready" | "unlocked" | "warn" | "locked" };

/** The "ready for production" indicator (PRD §11.02): are this order's files unlocked? */
export function productionFlag(o: {
  hasApprovedProof: boolean; hasPrintFiles: boolean; needsCsv: boolean; isUpload: boolean;
}): ProductionFlag {
  if (o.hasPrintFiles) return { label: "Files ready", tone: "ready" };
  if (!o.hasApprovedProof) return { label: "Locked", tone: "locked" };
  if (o.needsCsv) return { label: "Needs CSV", tone: "warn" };
  if (o.isUpload) return { label: "Use customer file", tone: "unlocked" };
  return { label: "Unlocked", tone: "unlocked" };
}

export const FLAG_STYLE: Record<ProductionFlag["tone"], string> = {
  ready: "bg-accent text-white",
  unlocked: "bg-accent/15 text-accent",
  warn: "bg-warm/30 text-[#7a4510]",
  locked: "bg-paper2 text-muted",
};
