import { useId } from "react";
import { DOT_COLOURS, dotGeometry } from "@/lib/dots";

/**
 * Text drawn as lit dots on a dim dot grid, like a shop sign. Renders as
 * plain SVG on the server: no canvas, no script. The optional block cursor
 * blinks with CSS and holds still for reduced-motion visitors.
 */
export default function DotText({
  text,
  label,
  scale = 1,
  pad = 1,
  cursor = false,
  grid = true,
  className,
}: {
  text: string;
  /** Accessible name. Defaults to the text itself. */
  label?: string;
  scale?: number;
  pad?: number;
  cursor?: boolean;
  /** Draw the unlit dots behind the text. */
  grid?: boolean;
  className?: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const g = dotGeometry(text, { scale, pad, cursor });
  const pattern = (name: string, r: number, fill: string) => (
    <pattern
      id={`${id}${name}`}
      width="1"
      height="1"
      patternUnits="userSpaceOnUse"
    >
      <circle cx=".5" cy=".5" r={r} fill={fill} />
    </pattern>
  );
  return (
    <svg
      className={`dot-text${className ? ` ${className}` : ""}`}
      viewBox={`0 0 ${g.cols} ${g.rows}`}
      role="img"
      aria-label={label ?? text}
      style={{ aspectRatio: `${g.cols} / ${g.rows}` }}
    >
      <defs>
        {pattern("d", 0.2, DOT_COLOURS.dim)}
        {pattern("l", 0.4, DOT_COLOURS.lit)}
        {pattern("c", 0.4, DOT_COLOURS.cursor)}
      </defs>
      {grid && <rect width={g.cols} height={g.rows} fill={`url(#${id}d)`} />}
      <path d={g.path} fill={`url(#${id}l)`} />
      {g.cursor && (
        <rect
          className="dot-cursor"
          x={g.cursor.x}
          y={g.cursor.y}
          width={g.cursor.width}
          height={g.cursor.height}
          fill={`url(#${id}c)`}
        />
      )}
    </svg>
  );
}
