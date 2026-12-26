export function HeartIcon({ filled = false, className }: { filled?: boolean; className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill={filled ? "currentColor" : "none"}
      aria-hidden="true"
      className={className}
    >
      <path
        d="M8 13.5 2.75 8.55a3.35 3.35 0 0 1 4.74-4.74L8 4.32l.51-.51a3.35 3.35 0 1 1 4.74 4.74L8 13.5Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function RemixIcon({ className }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="5" cy="4" r="1.75" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="11" cy="4" r="1.75" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="8" cy="12" r="1.75" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M5 5.75v1.1A2.15 2.15 0 0 0 7.15 9h1.7A2.15 2.15 0 0 0 11 6.85v-1.1M8 9v1.25"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
