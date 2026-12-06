import type { ReactNode } from "react";
import { getChatConfig } from "@/lib/chat";
import { holdingMode } from "@/lib/site";
import Logo from "./Logo";
import SiteFooter from "./SiteFooter";
import SiteChat from "./SiteChat";
import SiteHeader from "./SiteHeader";
import BagDrawer from "./cart/BagDrawer";

/** Header, footer and bag around every shop page. In holding mode the shop links are left out. */
export default function ShopFrame({ children }: { children: ReactNode }) {
  const holding = holdingMode();
  return (
    <div className="frame">
      <a className="skip" href="#content">
        Skip to content
      </a>
      {holding ? (
        <header className="site-header">
          <Logo />
        </header>
      ) : (
        <SiteHeader />
      )}
      <main id="content">{children}</main>
      <SiteFooter minimal={holding} />
      {!holding && <BagDrawer />}
      {/* Only when SITE_CHAT=on and a key is set. The key itself stays on the server. */}
      {!holding && getChatConfig() !== null && <SiteChat />}
    </div>
  );
}
