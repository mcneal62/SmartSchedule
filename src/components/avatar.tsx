/** Default member photo, like SmartHub's: a person outline in a red circle. */
export function Avatar({ size = 64 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
      <circle cx="32" cy="32" r="31" fill="#f25563" stroke="#c43d4b" strokeWidth="2" />
      <circle cx="32" cy="25" r="10" fill="white" stroke="#333" strokeWidth="2" />
      <path d="M13 52c3-9 10-14 19-14s16 5 19 14" fill="white" stroke="#333" strokeWidth="2" />
    </svg>
  );
}
