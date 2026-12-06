import type { ReactNode } from "react";

/**
 * Shared frame for the policy pages. A page shows the draft notice until the
 * owner has settled everything on it; a page passes `settled` once they have.
 */
export default function Policy({
  title,
  updated,
  settled = false,
  children,
}: {
  title: string;
  updated: string;
  settled?: boolean;
  children: ReactNode;
}) {
  return (
    <article className="policy">
      {!settled && (
        <p className="draft" role="note">
          Draft · awaiting owner review. Not yet in force; details marked “to
          confirm” will change before the shop opens.
        </p>
      )}
      <h1>{title}</h1>
      <p className="fine">Last updated {updated}</p>
      {children}
    </article>
  );
}
