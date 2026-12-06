import {
  COUNTRIES,
  CURRENCY,
  getProduct,
  isAvailable,
  isCountry,
  lineKey,
  SHIPPING,
  type CartLine,
  type Country,
} from "./core-catalog";

export type { Country };
export type CartTotals = {
  subtotal: number;
  shipping: number;
  total: number;
  /** The shop's currency, e.g. "NZD". */
  currency: string;
};
export const MAX_CART_LINES = 50;
export const MAX_LINE_QUANTITY = 10;

export class CartValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CartValidationError";
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validateCountry(input: unknown): Country {
  if (!isCountry(input)) {
    const labels = COUNTRIES.map((code) => SHIPPING[code].label);
    const list =
      labels.length > 1
        ? `${labels.slice(0, -1).join(", ")} or ${labels.at(-1)}`
        : labels[0];
    throw new CartValidationError(`Choose ${list} for delivery.`);
  }
  return input;
}

/** Only catalogue identifiers/options survive this boundary. Client prices are never used. */
export function validateCart(input: unknown): CartLine[] {
  if (!Array.isArray(input))
    throw new CartValidationError("Your bag must contain a list of items.");
  if (input.length > MAX_CART_LINES)
    throw new CartValidationError("Your bag can contain at most 50 lines.");
  const lines = new Map<string, CartLine>();
  for (const [index, value] of input.entries()) {
    const label = `Item ${index + 1}`;
    if (!object(value) || typeof value.productId !== "string")
      throw new CartValidationError(`${label}: choose a product.`);
    const product = getProduct(value.productId);
    if (!product)
      throw new CartValidationError(
        `${label}: this product is no longer in the collection.`,
      );
    // Coming-soon designs have a page but are not for sale, whatever the browser sends.
    if (!isAvailable(product))
      throw new CartValidationError(
        `${label}: ${product.name} is not on sale yet.`,
      );
    if (typeof value.size !== "string" || !product.sizes.includes(value.size))
      throw new CartValidationError(
        `${label}: choose a valid size for ${product.name}.`,
      );
    if (
      typeof value.quantity !== "number" ||
      !Number.isInteger(value.quantity) ||
      value.quantity < 1 ||
      value.quantity > MAX_LINE_QUANTITY
    ) {
      throw new CartValidationError(
        `${label}: quantity must be a whole number from 1 to 10.`,
      );
    }
    const line: CartLine = {
      productId: product.id,
      size: value.size,
      quantity: value.quantity,
    };
    const key = lineKey(line);
    const quantity = (lines.get(key)?.quantity ?? 0) + line.quantity;
    if (quantity > MAX_LINE_QUANTITY)
      throw new CartValidationError(
        `${product.name}: choose at most 10 of the same option.`,
      );
    lines.set(key, { ...line, quantity });
  }
  return [...lines.values()];
}

/** Invalid/stale storage resets safely; checkout always validates again on the server. */
export function normaliseCart(input: unknown): CartLine[] {
  try {
    return validateCart(input);
  } catch {
    return [];
  }
}

/** All amounts are whole cents of the shop's currency, wherever the order ships. */
export function calculateTotals(
  input: readonly CartLine[],
  country: Country,
): CartTotals {
  const lines = validateCart(input);
  const rule = SHIPPING[validateCountry(country)];
  const subtotal = lines.reduce(
    (sum, line) => sum + getProduct(line.productId)!.price * line.quantity,
    0,
  );
  const items = lines.reduce((sum, line) => sum + line.quantity, 0);
  const shipping =
    subtotal === 0 || subtotal >= rule.freeAbove
      ? 0
      : rule.amount + rule.extra * (items - 1);
  return { subtotal, shipping, total: subtotal + shipping, currency: CURRENCY };
}
