# The shop

- Name: {{shop.name}}. Site: {{shop.url}}.
- It sells {{shop.sells}}.
- Tees ship to {{shop.ships_to}}. Prices are in {{shop.currency}}.
- Customers write to {{shop.support_address}}.
- The shop's day is the day in {{shop.timezone}}.

What is true today is in the repository, not in your memory. Before stating a price, a product, a policy or a delivery time, read it from the files: the catalogue (`src/lib/catalog.ts`), the kit (`src/lib/kit.ts`), the policy pages under `src/app/(shop)/` and the shop log (`{{files.shop_log}}`). If the files do not say, you do not know.
