import Link from "next/link";
import { liveActivity } from "@/lib/activity";
import { shopStatus } from "@/lib/shop-log";
import { SITE } from "@/lib/site";
import DotText from "./DotText";
import LiveFeed from "./LiveFeed";
import ShopLog from "./ShopLog";

/**
 * The lit sign, the promise, and the shop's own record where a product shot
 * would normally go: the live window when it is switched on and has something
 * to show, the shop log otherwise.
 */
export default function Hero() {
  const log = <ShopLog limit={6} title="Shop log · what the shop did" more />;
  return (
    <div className="hero" id="top">
      <div className="txt">
        <DotText
          className="sign"
          text={SITE.sign}
          scale={2}
          pad={2}
          cursor
          label={`${SITE.name}, in lit dots, followed by an orange cursor`}
        />
        <h1>{SITE.story}</h1>
        <p className="lede">{SITE.promise}</p>
        <p className="status">
          {shopStatus().map((item, index) => (
            <span key={item.label}>
              {index > 0 && " · "}
              {item.label}: <b>{item.value}</b>
            </span>
          ))}
        </p>
        <p className="actions">
          {SITE.heroActions.map((action, index) => (
            <Link
              key={action.href}
              className={index === 0 ? "btn solid" : "btn"}
              href={action.href}
            >
              {action.label}
            </Link>
          ))}
        </p>
      </div>
      {liveActivity() === "off" ? (
        log
      ) : (
        <LiveFeed title="Live · in the shop right now" limit={8} more>
          {log}
        </LiveFeed>
      )}
    </div>
  );
}
