/** A member's name with their ID number beside it, unless the department hides ID numbers. */
export function MemberName({
  name,
  memberNumber,
  showId,
  className = "",
}: {
  name: string;
  memberNumber: string | null;
  showId: boolean;
  className?: string;
}) {
  return (
    <span className={className}>
      {name}
      {showId && memberNumber && <span className="ml-2 text-xs font-normal text-muted">ID {memberNumber}</span>}
    </span>
  );
}
