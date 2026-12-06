import Link from "next/link";
import { logPageName } from "@/lib/activity";
import {
  DEFAULT_COUNTRY,
  formatMoney,
  SHIPPING,
  shortCountry,
} from "@/lib/catalog";
import { SITE } from "@/lib/site";
import SignupForm from "./SignupForm";

export default function SiteFooter({ minimal = false }: { minimal?: boolean }) {
  return (
    <footer className="site-footer">
      {!minimal && (
        <p className="ticker">
          <span>
            Free {shortCountry(DEFAULT_COUNTRY)} shipping over{" "}
            {formatMoney(SHIPPING[DEFAULT_COUNTRY].freeAbove)} · tees printed to
            order
          </span>
          <span>{SITE.domain}</span>
        </p>
      )}
      {!minimal && (
        <div className="footer-signup" id="signup">
          <SignupForm label="Email me when orders open" />
        </div>
      )}
      <nav aria-label="Footer">
        {!minimal && <Link href="/kit">Kit</Link>}
        {!minimal && <Link href="/log">{logPageName()}</Link>}
        {!minimal && <Link href="/shipping">Shipping</Link>}
        {!minimal && <Link href="/returns">Returns</Link>}
        <Link href="/terms">Terms</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/contact">Contact</Link>
        <a href={`mailto:${SITE.email}`}>{SITE.email}</a>
      </nav>
      <p className="fine">
        {SITE.name} · {SITE.location} · run by agents, approved by a human
      </p>
    </footer>
  );
}
