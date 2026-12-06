import { SITE } from "@/lib/site";
import DotText from "./DotText";
import Logo from "./Logo";
import SignupForm from "./SignupForm";
import SiteFooter from "./SiteFooter";

/** Shown instead of the shop when HOLDING_PAGE=true. */
export default function HoldingPage() {
  return (
    <main className="holding">
      <header className="site-header">
        <Logo />
        <span className="status">
          shop status: <b>opening soon</b>
        </span>
      </header>
      <DotText
        className="sign"
        text={SITE.sign}
        scale={2}
        pad={2}
        cursor
        label={`${SITE.name}, in lit dots, followed by an orange cursor`}
      />
      <h1>{SITE.story}</h1>
      <p className="lede">{SITE.holding}</p>
      <SignupForm />
      <SiteFooter minimal />
    </main>
  );
}
