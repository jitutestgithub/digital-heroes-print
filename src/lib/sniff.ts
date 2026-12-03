/** Magic-byte sniffing — never trust a filename or a client-declared MIME type. */
export type SniffKind = "png" | "jpg" | "pdf" | "svg" | "ai";

export function sniff(buf: Uint8Array, kind: SniffKind): boolean {
  const head = (n: number) => Array.from(buf.slice(0, n));
  const text = new TextDecoder().decode(buf.slice(0, 4096));
  switch (kind) {
    case "png": return head(4).join() === "137,80,78,71";
    case "jpg": return head(3).join() === "255,216,255";
    case "pdf": return text.startsWith("%PDF");
    case "ai": return text.startsWith("%PDF") || text.startsWith("%!PS");
    case "svg": {
      const full = new TextDecoder().decode(buf);
      return /<svg[\s>]/i.test(full) && !/<script|on\w+\s*=|javascript:/i.test(full); // no active content
    }
  }
}

/** Detects PNG vs JPG from content, or null. */
export const imageKind = (buf: Uint8Array): "png" | "jpg" | null =>
  sniff(buf, "png") ? "png" : sniff(buf, "jpg") ? "jpg" : null;
