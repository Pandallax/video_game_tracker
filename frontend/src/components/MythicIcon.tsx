/** A scalable approximation of Xbox's "Mythic" achievement-rarity badge
 * (teal/green laurel wreath around a faceted star) -- not the literal
 * Microsoft asset, which isn't available to embed here. */
export function MythicIcon({ className, title }: { className?: string; title?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" role="img" aria-label={title}>
      {title && <title>{title}</title>}
      <defs>
        <radialGradient id="mythic-bg" cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#eafff4" />
          <stop offset="35%" stopColor="#4fd8ab" />
          <stop offset="75%" stopColor="#1f8f68" />
          <stop offset="100%" stopColor="#0f5c42" />
        </radialGradient>
        <linearGradient id="mythic-star" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#cfeee0" />
        </linearGradient>
      </defs>

      <circle cx="50" cy="50" r="48" fill="url(#mythic-bg)" stroke="#bdf5de" strokeWidth="2" />

      {/* Laurel wreath -- mirrored leaf clusters curling up each side. */}
      <g fill="none" stroke="#eafff4" strokeWidth="2.5" strokeLinecap="round" opacity="0.9">
        <path d="M30 78 C18 72, 14 58, 18 44 C20 36, 25 30, 30 26" />
        <path d="M24 70 C18 66, 20 60, 24 56" />
        <path d="M21 58 C16 55, 17 49, 21 45" />
        <path d="M20 46 C16 43, 17 38, 21 35" />
        <path d="M70 78 C82 72, 86 58, 82 44 C80 36, 75 30, 70 26" />
        <path d="M76 70 C82 66, 80 60, 76 56" />
        <path d="M79 58 C84 55, 83 49, 79 45" />
        <path d="M80 46 C84 43, 83 38, 79 35" />
      </g>

      {/* Faceted center star/diamond. */}
      <path
        d="M50 22 L58 42 L78 50 L58 58 L50 78 L42 58 L22 50 L42 42 Z"
        fill="url(#mythic-star)"
        stroke="#1f8f68"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M50 22 L58 42 L50 50 L42 42 Z" fill="#ffffff" opacity="0.85" />
      <path d="M50 78 L58 58 L50 50 L42 58 Z" fill="#9fd9c2" opacity="0.6" />

      {/* Corner sparkle accents. */}
      <path d="M18 20 L20 25 L25 27 L20 29 L18 34 L16 29 L11 27 L16 25 Z" fill="#eafff4" opacity="0.85" />
      <path d="M84 72 L85.5 76 L89 77.5 L85.5 79 L84 83 L82.5 79 L79 77.5 L82.5 76 Z" fill="#eafff4" opacity="0.85" />
    </svg>
  )
}
