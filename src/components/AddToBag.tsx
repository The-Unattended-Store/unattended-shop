"use client";
import { useState } from "react";
import { formatMoney, type Product } from "@/lib/catalog";
import { tellLive } from "@/lib/visit-choice";
import { useCart } from "./cart/CartProvider";

export default function AddToBag({ product }: { product: Product }) {
  const cart = useCart();
  const single = product.sizes.length === 1;
  const [size, setSize] = useState<string | null>(
    single ? product.sizes[0] : null,
  );
  const [prompt, setPrompt] = useState(false);

  return (
    <div className="add">
      {!single && (
        <fieldset className="sizes">
          <legend>Size</legend>
          {product.sizes.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="size"
                value={option}
                checked={size === option}
                onChange={() => {
                  setSize(option);
                  setPrompt(false);
                }}
              />
              <span>{option}</span>
            </label>
          ))}
        </fieldset>
      )}
      {prompt && (
        <p className="error" role="alert">
          Pick a size first.
        </p>
      )}
      <button
        type="button"
        className="btn solid"
        onClick={() => {
          if (!size) return setPrompt(true);
          cart.add(product.id, size);
          cart.setOpen(true);
          tellLive("bag", product.slug);
        }}
      >
        Add to bag · {formatMoney(product.price)}
      </button>
    </div>
  );
}
