---
id: brand
order: 2
title: Brand
who: agent
model: large
needs: ["identity"]
open:
  - "public/fonts"
  - "shop.config.json"
  - "src/lib/dots.ts"
  - "src/app/globals.css"
  - "src/components/Logo.tsx"
  - "src/components/Hero.tsx"
  - "src/components/DotText.tsx"
  - "src/app/icon.svg"
  - "src/app/opengraph-image.tsx"
  - "src/app/twitter-image.tsx"
  - "src/app/page.tsx"
  - "src/app/(shop)/story"
  - "harness/shared/voice.md"
look: ["/", "/story"]
checks:
  - "signoff:brand"
---

# Brand

How the shop looks and sounds.

**Ask the owner**

Do they have a brand already?

- **Yes:** ask where it is: a folder of files, a live site, a brand guide. Read it and take from it the colours, the type, the logo and the way it writes. Do not invent what is not there; ask.
- **No:** work it out with them. Offer two or three directions, each as a name for the feeling, a small palette, a type choice and three sentences written in that voice. Let them choose and change. Draw a simple wordmark; do not copy another company's mark.

**Build**

- Colours and type: the variables at the top of `src/app/globals.css`. Keep text readable against its background.
- A font of the shop's own, if the owner has one: the owner gives you the files and confirms they hold the licence, and you add them as `public/fonts/README.md` describes. Never link to an outside font service and never download a font yourself. With no files, choose from fonts every device already has and say so.
- `theme` in `shop.config.json`: whether the look is `light` or `dark`, and the colour a phone's browser bar takes. Set both to match.
- The logo, the icon and the two share images.
- The homepage (`src/app/page.tsx`, `Hero.tsx`) and the story page, in the shop's own words.
- `harness/shared/voice.md`: how the shop sounds. Every agent job reads this before it writes, so make it specific: what it says, what it never says, two example sentences.

**Done when**

The owner has looked at the homepage in the browser at phone and desktop width and signed off: `npm run setup -- signoff brand`.
