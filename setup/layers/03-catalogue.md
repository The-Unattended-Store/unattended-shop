---
id: catalogue
order: 3
title: Catalogue
who: agent
model: large
needs: ["identity"]
open:
  - "src/lib/designs.ts"
  - "src/lib/catalog.ts"
  - "src/lib/product-presentation.ts"
  - "public/products"
look: ["/shop", "/products/{product}"]
checks:
  - "absent:src/lib/designs.ts|sample-one"
  - "signoff:catalogue"
---

# Catalogue

What the shop sells.

**Ask the owner**

- What kinds of thing: one kind or several. For each: its name, its options (sizes, colours, or none), and what a buyer needs to know before buying.
- Each product: name, price, a short description, and its pictures.
- Which are on sale now and which are coming.

**Build**

- `src/lib/designs.ts` holds the products. Replace every sample. The fields a product page shows are the shop's own, so shape them for what is sold: a candle has a scent and a burn time, not a garment and a print size.
- `src/lib/catalog.ts` holds this shop's own product type and what its pages show. Shape `Product` for what is sold. Every product must still have what `CoreProduct` in `src/lib/core-catalog.ts` asks for (an id, a name, a price, its options, whether it is on sale), a `checkoutNote` (the one line the payment page shows under its name) and a `listing`: its page address, its title and description as a search result shows them, its picture, and any details a product feed should carry. Search engines and the merchant feed are told only what is in the listing, and the storefront contract needs one for every product on sale. `core-catalog.ts` is core and is not yours to change.
- Pictures go in `public/products/`. A picture that is not a photograph of the real thing is labelled as what it is (`status: "mockup"` or `"placeholder"`). Never present a generated picture as a photo.

Prices are whole cents of the shop's currency and are only ever read from this file by the server.

**Done when**

No sample product is left, `npm run typecheck` and `npm test` pass, and the owner has checked every name, price and description: `npm run setup -- signoff catalogue`.
