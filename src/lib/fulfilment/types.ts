/**
 * The supplier slot: what the order hand-off, the sweep and the shipped
 * notice need from whoever makes or packs a paid order. One file per supplier
 * under providers/. Nothing outside this folder calls a supplier by name.
 *
 * What a provider can never do, because nothing here lets it:
 *   - confirm, pay for or cancel an order. There is no such method. An order
 *     is created unconfirmed and the owner makes the last click.
 *   - change the limits. They are checked in handoff.ts, above this
 *     interface, and a provider is not asked about them.
 *   - see a price from the browser. It is given lines the server read back
 *     from the payment service.
 */

/** Where the parcel goes, as the payment service collected it. Never logged. */
export type Recipient = {
  name: string;
  address1: string;
  address2?: string;
  city: string;
  state_code?: string;
  country_code: string;
  zip: string;
  phone?: string;
};

/** One line of a paid order: the shop's own product id and option. */
export type OrderLine = { productId: string; size: string; quantity: number };

/** A line in the supplier's own terms. Only the supplier reads the rest of it. */
export type SupplierItem = { quantity: number } & Record<string, unknown>;

/** The payment an order belongs to. */
export type OrderContext = {
  sessionId: string;
  /** The payment's own id at the payment service, when it has one. */
  paymentIntent: string | null;
};

export type SupplierOrder = {
  id: number | string;
  /** Our reference: 32 characters made from the payment session id. */
  externalId: string | null;
  /**
   * The supplier's word for where the order is. The ones the shop acts on:
   * "draft" (waiting for the owner), "failed", "onhold", "canceled",
   * "fulfilled". Anything else is treated as in progress.
   */
  status: string;
  /** Seconds since 1970. */
  created: number;
  /** What the supplier charges for it, in cents of `currency`, when it says. */
  costTotal: number | null;
  currency: string | null;
  shipments: {
    id: string;
    carrier: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
  }[];
};

export type Estimate = { total: number | null; currency: string | null };

/** The supplier could not be reached or is busy. Safe to try again later. */
export class SupplierUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SupplierUnavailableError";
  }
}

/** The supplier understood the request and said no. Trying again will not help. */
export class SupplierRefusedError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "SupplierRefusedError";
  }
}

export interface Supplier {
  /** The provider's name, as shop.config.json spells it. */
  readonly name: string;
  /** How messages to the owner name it: "Printful", "your own stock". */
  readonly label: string;
  /**
   * True when the supplier charges the shop for each order. The cost limits
   * are checked only then; a shop that packs its own orders is charged
   * nothing, so there is no cost to check.
   */
  readonly charges: boolean;
  /**
   * The name under which the supplier's order id is noted on the payment, so
   * either record can be found from the other. Null when the supplier keeps
   * its own note there.
   */
  readonly noteKey: string | null;
  /**
   * True when the supplier keeps its record on the payment itself, so an
   * order with no payment (one a discount made free) cannot be listed.
   */
  readonly needsPayment: boolean;
  /**
   * Every line in the supplier's own terms, or the first line it has no
   * product for. Never a guess: a line that is not matched exactly is
   * `unmatched`.
   */
  match(
    lines: readonly OrderLine[],
  ): { items: SupplierItem[] } | { unmatched: OrderLine };
  /** What the order would cost. Creates nothing. */
  estimate(
    recipient: Recipient,
    items: readonly SupplierItem[],
    order: OrderContext,
  ): Promise<Estimate>;
  /** The order with our reference, or null when there is none yet. */
  find(externalId: string, order: OrderContext): Promise<SupplierOrder | null>;
  /**
   * Creates the order UNCONFIRMED: nothing is made, posted or charged until
   * the owner acts. Must refuse a second order with the same reference.
   */
  createDraft(
    externalId: string,
    recipient: Recipient,
    items: readonly SupplierItem[],
    order: OrderContext,
  ): Promise<SupplierOrder | null>;
  /** One order by the supplier's own id, read fresh. */
  get(id: number | string): Promise<SupplierOrder | null>;
  /** Recent orders, newest first, for the sweep and the daily limits. */
  list(): Promise<SupplierOrder[]>;
}

export type Env = Record<string, string | undefined>;

/** What a provider is built from. It returns null when it is not connected. */
export type SupplierFactory = (
  env: Env,
  fetchImpl: typeof fetch,
) => Supplier | null;
