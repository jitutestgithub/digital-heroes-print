/**
 * Vector sample artwork per division. Used for tiles and as the gallery's placeholder
 * until real job photos are added. Pure SVG, no assets to load, themed via CSS variables.
 */
const A = "var(--accent)";
const W = "var(--warm)";
const I = "var(--ink)";
const P = "var(--paper)";

export default function WorkArt({ slug, className }: { slug: string; className?: string }) {
  return (
    <svg viewBox="0 0 200 130" role="img" aria-label={`${slug.replace("-", " ")} sample`} className={className}>
      {slug === "labels-stickers" && (
        <g>
          <circle cx="62" cy="62" r="38" fill={A} />
          <circle cx="62" cy="62" r="38" fill="none" stroke={P} strokeWidth="2" strokeDasharray="4 4" transform="scale(.86) translate(10 10)" />
          <text x="62" y="68" textAnchor="middle" fontSize="20" fontWeight="700" fill={P} fontFamily="var(--font-head)">HELLO</text>
          <rect x="108" y="22" width="62" height="40" rx="10" fill={W} transform="rotate(8 139 42)" />
          <rect x="112" y="76" width="64" height="34" rx="17" fill={I} transform="rotate(-6 144 93)" />
          <text x="144" y="98" textAnchor="middle" fontSize="13" fontWeight="700" fill={P} fontFamily="var(--font-head)" transform="rotate(-6 144 93)">PRINT</text>
        </g>
      )}
      {slug === "race-numbers" && (
        <g>
          <rect x="34" y="16" width="132" height="98" rx="6" fill="#fff" stroke={I} strokeWidth="1.5" />
          {[[42, 24], [158, 24], [42, 106], [158, 106]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="3" fill={I} opacity=".35" />)}
          <text x="100" y="40" textAnchor="middle" fontSize="11" fontWeight="700" letterSpacing="2" fill={I} fontFamily="var(--font-head)">ASHA RAO</text>
          <text x="100" y="98" textAnchor="middle" fontSize="62" fontWeight="800" fill={A} fontFamily="var(--font-head)">247</text>
        </g>
      )}
      {slug === "mtb-boards" && (
        <g>
          <path d="M40 104 V46 Q40 18 100 18 Q160 18 160 46 V104 Z" fill={W} />
          <path d="M40 104 V46 Q40 18 100 18 Q160 18 160 46 V104 Z" fill="none" stroke={I} strokeWidth="2" />
          <text x="100" y="86" textAnchor="middle" fontSize="54" fontWeight="800" fill={I} fontFamily="var(--font-head)">42</text>
          <rect x="84" y="26" width="32" height="6" rx="3" fill={I} opacity=".25" />
        </g>
      )}
      {slug === "stamps" && (
        <g>
          <rect x="82" y="14" width="36" height="46" rx="14" fill={I} />
          <rect x="66" y="58" width="68" height="14" rx="3" fill={W} />
          <rect x="60" y="72" width="80" height="8" rx="2" fill={I} />
          <rect x="48" y="94" width="104" height="22" rx="3" fill="none" stroke={A} strokeWidth="2.5" />
          <text x="100" y="110" textAnchor="middle" fontSize="13" fontWeight="800" letterSpacing="2" fill={A} fontFamily="var(--font-head)">APPROVED</text>
        </g>
      )}
      {slug === "trophies" && (
        <g>
          <path d="M70 22 H130 V56 Q130 82 100 86 Q70 82 70 56 Z" fill={W} />
          <path d="M70 30 H52 Q52 56 72 60 M130 30 H148 Q148 56 128 60" fill="none" stroke={W} strokeWidth="6" strokeLinecap="round" />
          <rect x="94" y="86" width="12" height="16" fill={W} />
          <rect x="72" y="102" width="56" height="12" rx="3" fill={I} />
          <text x="100" y="52" textAnchor="middle" fontSize="20" fontWeight="800" fill={P} fontFamily="var(--font-head)">1st</text>
        </g>
      )}
      {slug === "laser-cut" && (
        <g>
          <rect x="30" y="16" width="140" height="98" rx="4" fill="none" stroke={A} strokeWidth="2" strokeDasharray="6 4" />
          <circle cx="100" cy="65" r="30" fill="none" stroke={I} strokeWidth="2" />
          {Array.from({ length: 8 }).map((_, i) => (
            <rect key={i} x="95" y="26" width="10" height="16" rx="2" fill={I} transform={`rotate(${i * 45} 100 65)`} />
          ))}
          <circle cx="100" cy="65" r="12" fill={A} />
          {[[44, 30], [156, 30], [44, 100], [156, 100]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="4" fill="none" stroke={I} strokeWidth="1.5" />)}
        </g>
      )}
    </svg>
  );
}
