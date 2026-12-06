---
id: extras
order: 12
title: Extras
who: agent
model: standard
optional: true
needs: ["storefront"]
open:
  - "shop.config.json"
  - "src/app/(shop)/log"
  - "src/app/(shop)/kit/page.tsx"
  - "src/components/ShopLog.tsx"
  - "src/components/BuyKit.tsx"
  - "src/components/Dashboard.tsx"
  - "src/components/LiveFeed.tsx"
  - "src/components/MemberGate.tsx"
  - "src/components/SiteChat.tsx"
  - "src/components/VisitChoice.tsx"
  - "src/lib/activity-text.ts"
  - "src/lib/dashboard-text.ts"
  - "src/lib/chat-facts.ts"
  - "content/shop-log.json"
checks:
  - "signoff:extras"
---

# Extras

The site chat, the live window, the members' dashboard and the public shop log. Each is off until switched on, and the shop is complete without any of them.

**Ask the owner** which they want. For each one they do not want, take its link out of `nav` and `heroActions` in `shop.config.json` and say so. For each one they do:

- **Shop log:** remove the sample lines from `content/shop-log.json`. It is public, and after setup the daily log job is the only thing that edits it.
- **Site chat:** the facts it is given are in `src/lib/chat-facts.ts`. Make them true for this shop. It needs `SITE_CHAT=on` and the owner's own `ANTHROPIC_API_KEY`.
- **Live window and dashboard:** both need the records layer. `LIVE_ACTIVITY` and `MEMBER_DASHBOARD` switch them.

**Done when**

The owner has chosen, the ones they chose read true for this shop, and no sample log line is left: `npm run setup -- signoff extras`.
