import Link from "next/link";
import { logPageName } from "@/lib/activity";
import { SITE } from "@/lib/site";
import Logo from "./Logo";
import BagButton from "./cart/BagButton";

export default function SiteHeader() {
  return (
    <header className="site-header">
      <Logo />
      <BagButton />
      <nav aria-label="Main">
        {SITE.nav.map((item) => (
          <Link key={item.href} href={item.href}>
            {item.href === "/log" ? logPageName() : item.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
