---
id: storefront
order: 4
title: Storefront
who: agent
model: large
needs: ["brand", "catalogue"]
open:
  - "shop.config.json"
  - "src/app/(shop)/layout.tsx"
  - "src/app/(shop)/checkout"
  - "src/components/AddToBag.tsx"
  - "src/components/ClearBag.tsx"
  - "src/components/ShopFrame.tsx"
  - "src/components/HoldingPage.tsx"
  - "src/components/SignupForm.tsx"
  - "src/components/cart/BagDrawer.tsx"
  - "src/components/cart/BagButton.tsx"
  - "src/app/(shop)/shop"
  - "src/app/(shop)/products"
  - "src/app/(shop)/contact"
  - "src/app/(shop)/kit/page.tsx"
  - "src/app/not-found.tsx"
  - "src/components/ProductCard.tsx"
  - "src/components/ShopListing.tsx"
  - "src/components/ProductGallery.tsx"
  - "src/components/ProductImage.tsx"
  - "src/components/SiteHeader.tsx"
  - "src/components/SiteFooter.tsx"
  - "src/lib/page-meta.ts"
look: ["/", "/shop", "/products/{product}", "/contact"]
checks:
  - "signoff:storefront"
---

# Storefront

The pages a customer walks through: the shop, a product, the bag, contact.

**Build**

- The shop and product pages, so they show what this shop's products need shown. Take out anything written for garments if the shop sells none.
- The header, footer and menu. `nav` and `heroActions` in `shop.config.json` are yours: list what this shop really has, and nothing it does not. A shop with no download has no "Download" link.
- The bag, the option picker and the pages a customer sees after paying or cancelling. Lay them out and word them for this shop. What they do stays as it is: the bag sends only a product, an option and a quantity, and the server works out every price.
- `src/lib/page-meta.ts`: the titles and descriptions of every page, in the shop's words.
- If the shop sells a download, its sales page is `src/app/(shop)/kit/page.tsx`. If it sells none, say so to the owner and leave the page for the extras layer to switch off.

How the bag talks to the server is not yours to change: `src/components/cart/CartProvider.tsx` and the checkout itself are core.

**The contract**

You may lay the pages out any way the owner wants. What has to stay true is in `tests/contract/storefront.test.ts`, which reads the built pages: every product on sale has a page showing its name and the server's price; the home page and every product page link to the four policies; no page loads anything from another site; every page has a title and its language; the bag sends the order to this shop's own checkout and never a price. Run `npm run build`, then `npm test`. Those tests are the kit's and are not yours to edit.

**Done when**

Every page reads as this shop, nothing mentions the sample shop, `npm run build` passes, and the owner has clicked through home, shop, a product and the bag: `npm run setup -- signoff storefront`.
