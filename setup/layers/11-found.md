---
id: found
order: 11
title: Being found
who: agent
model: standard
needs: ["storefront"]
open:
  - "src/lib/page-meta.ts"
checks:
  - "signoff:found"
---

# Being found

Search engines, AI assistants, the merchant feed and the page counter.

**Build**

- Check every page's title and description in `src/lib/page-meta.ts` reads well in a search result.
- Tell the owner what each switch does and leave every one of them to the owner: `ALLOW_INDEXING` (off until going live), `AI_CRAWLERS`, `SITE_ANALYTICS`, `GA_MEASUREMENT_ID`.

**The owner does**

Adds the site to Google Search Console and Bing Webmaster Tools and, if they sell physical goods, to Merchant Center with the feed at `/merchant-feed.xml`. These are their accounts; an agent does not create them.

**Done when**

The owner knows what each switch does and has decided which they want: `npm run setup -- signoff found`. The site stays hidden from search engines until the last layer.
