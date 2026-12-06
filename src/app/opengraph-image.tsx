import { ImageResponse } from "next/og";
import { DOT_COLOURS, dotGeometry, dotSvgString } from "@/lib/dots";
import { SITE } from "@/lib/site";

export const alt = `${SITE.name}, in lit dots, followed by an orange cursor`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  const options = { scale: 2, pad: 2, cursor: true };
  const sign = dotGeometry(SITE.sign, options);
  const width = 1040;
  const height = Math.round((width * sign.rows) / sign.cols);
  const src = `data:image/svg+xml;base64,${Buffer.from(dotSvgString(SITE.sign, options)).toString("base64")}`;
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 80,
        background: DOT_COLOURS.background,
        color: DOT_COLOURS.lit,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img src={src} width={width} height={height} />
      <div
        style={{
          display: "flex",
          marginTop: 56,
          fontSize: 44,
          lineHeight: 1.25,
        }}
      >
        {SITE.story}
      </div>
      <div
        style={{
          display: "flex",
          marginTop: 36,
          fontSize: 26,
          color: "#8a968c",
        }}
      >
        {`${SITE.domain} · ${SITE.tagline}`}
      </div>
    </div>,
    size,
  );
}
