"use client";

import Image from "next/image";
import { useId, useRef, useState } from "react";
import { formatPrint, isGarment, type Product } from "@/lib/catalog";
import { hasStudioImage, productImageSrc } from "@/lib/product-presentation";
import ProductImage from "./ProductImage";

export default function ProductGallery({ product }: { product: Product }) {
  const [view, setView] = useState<"full" | "detail">("full");
  // Where the pointer is over the picture, as percentages: the point zoomed on.
  const [lens, setLens] = useState<{ x: number; y: number } | null>(null);
  // Inside the large view: shown to fit, or at more than twice the size.
  const [close, setClose] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const imageId = useId();
  const item = isGarment(product) ? "garment" : "item";
  const fullLabel =
    product.spec.placement === "Upper back" ? "Back view" : `Full ${item}`;
  const detailLabel =
    product.spec.method === "Embroidery" ? "Embroidery detail" : "Print detail";
  const views = [
    { key: "full" as const, label: fullLabel },
    ...(product.image.detail
      ? [{ key: "detail" as const, label: detailLabel }]
      : []),
  ];
  const open = () => {
    setLens(null);
    setClose(false);
    dialog.current?.showModal();
  };
  // In the large view a click zooms in on the point clicked, and out again.
  const zoom = (event: React.MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget;
    const rect = box.getBoundingClientRect();
    const x = (event.clientX - rect.left + box.scrollLeft) / box.scrollWidth;
    const y = (event.clientY - rect.top + box.scrollTop) / box.scrollHeight;
    const next = !close;
    setClose(next);
    if (next)
      requestAnimationFrame(() => {
        const now = stage.current;
        if (!now) return;
        now.scrollLeft = x * now.scrollWidth - now.clientWidth / 2;
        now.scrollTop = y * now.scrollHeight - now.clientHeight / 2;
      });
  };
  return (
    <div className="product-gallery">
      <figure
        className={`product-figure${lens ? " zooming" : ""}`}
        id={imageId}
        style={
          lens
            ? ({
                "--zx": `${lens.x}%`,
                "--zy": `${lens.y}%`,
              } as React.CSSProperties)
            : undefined
        }
        // A mouse zooms by pointing. A finger opens the large view instead.
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse") return;
          const rect = event.currentTarget.getBoundingClientRect();
          setLens({
            x: ((event.clientX - rect.left) / rect.width) * 100,
            y: ((event.clientY - rect.top) / rect.height) * 100,
          });
        }}
        onPointerLeave={() => setLens(null)}
        onClick={open}
      >
        <ProductImage
          product={product}
          view={view}
          sizes="(max-width: 720px) 100vw, 1200px"
          priority
        />
        <button
          type="button"
          className="image-enlarge"
          onClick={(event) => {
            event.stopPropagation();
            open();
          }}
          aria-label={`Enlarge ${product.name} ${view === "full" ? fullLabel.toLowerCase() : detailLabel.toLowerCase()}`}
        >
          <span aria-hidden="true">↗</span> Enlarge
        </button>
      </figure>
      <div className="gallery-thumbs" role="group" aria-label="Product views">
        {views.map((entry, index) => (
          <button
            key={entry.key}
            type="button"
            aria-pressed={view === entry.key}
            aria-controls={imageId}
            onClick={() => setView(entry.key)}
          >
            <Image
              src={productImageSrc(product, entry.key)}
              alt=""
              width={160}
              height={160}
              sizes="80px"
              className={
                entry.key === "full" && hasStudioImage(product)
                  ? "on-studio"
                  : undefined
              }
            />
            <span>
              0{index + 1} / {entry.label}
            </span>
          </button>
        ))}
      </div>
      <p className="gallery-hint">
        Point at the picture to zoom in. Click or tap it to open it large.
      </p>
      <p className="gallery-caption" aria-live="polite">
        {view === "detail"
          ? `${product.spec.placement} · ${formatPrint(product)}. Artwork detail, shown larger for readability.`
          : hasStudioImage(product)
            ? `Digital concept mockup. Final ${item}, fit and colour will be confirmed with printed samples.`
            : product.image.status === "mockup"
              ? `Digital mockup. Final ${item} and print details await sample approval.`
              : `Photograph of the printed ${item}.`}
      </p>
      <dialog
        ref={dialog}
        className="image-dialog"
        aria-labelledby={titleId}
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current.close();
        }}
      >
        <div className="image-dialog-head">
          <p id={titleId} className="heading-label">
            {product.name} · {view === "full" ? fullLabel : detailLabel}
          </p>
          <button
            type="button"
            className="link"
            onClick={() => dialog.current?.close()}
          >
            Close [esc]
          </button>
        </div>
        {views.length > 1 && (
          <div
            className="gallery-controls"
            role="group"
            aria-label="Product views"
          >
            {views.map((entry, index) => (
              <button
                key={entry.key}
                type="button"
                aria-pressed={view === entry.key}
                onClick={() => {
                  setView(entry.key);
                  setClose(false);
                }}
              >
                0{index + 1} / {entry.label}
              </button>
            ))}
          </div>
        )}
        <div
          ref={stage}
          className={`zoom-stage${close ? " close" : ""}`}
          onClick={zoom}
        >
          <Image
            src={productImageSrc(product, view)}
            alt={`${product.name}, ${view === "full" ? `${fullLabel.toLowerCase()} digital mockup` : detailLabel.toLowerCase()}`}
            width={1600}
            height={1600}
            sizes={close ? "2400px" : "(max-width: 1000px) 94vw, 960px"}
          />
        </div>
        <p className="gallery-hint">
          <button
            type="button"
            className="linkish"
            onClick={() => setClose(!close)}
          >
            {close ? "Zoom out" : "Zoom in"}
          </button>
          {close
            ? " · drag or scroll to move around"
            : " · or click the picture where you want a closer look"}
        </p>
        {product.image.status === "mockup" && (
          <p className="gallery-caption">
            Digital mockup, not a sample photograph. Final {item}, colour and
            print placement await sample approval.
          </p>
        )}
      </dialog>
    </div>
  );
}
