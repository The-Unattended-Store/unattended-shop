import Link from "next/link";
import { SITE } from "@/lib/site";

/** The wordmark: lowercase monospace shop name and a blinking orange block cursor. */
export default function Logo({ short = false }: { short?: boolean }) {
  return (
    <Link className="logo" href="/" aria-label={`${SITE.name} home`}>
      {short ? SITE.wordmark.slice(0, 1) : SITE.wordmark}
      <span className="cur" aria-hidden="true" />
    </Link>
  );
}
