# Fonts

A font the shop uses goes here as a file, and is named in `src/app/globals.css` with `@font-face`. The site loads nothing from anywhere else: its security policy allows fonts from the shop's own address only, so a link to a font service will not work, and should not.

- Use `.woff2` files.
- The owner supplies the files and holds the licence to use them on a website. An agent does not download a font for them.
- Keep a system font after it in the list, for the moment before the file arrives.

```css
@font-face {
  font-family: "Shop Heading";
  src: url("/fonts/shop-heading.woff2") format("woff2");
  font-weight: 700;
  font-display: swap;
}
```
