"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_COUNTRY,
  isCountry,
  lineKey,
  type CartLine,
} from "@/lib/catalog";
import { MAX_LINE_QUANTITY, normaliseCart, type Country } from "@/lib/commerce";
import type { CommerceMode } from "@/lib/stripe";

const STORAGE_KEY = "unattended:bag:v1";

type CartContext = {
  lines: CartLine[];
  count: number;
  country: Country;
  open: boolean;
  /** False until the saved bag has been read, so the count never flickers wrong. */
  ready: boolean;
  mode: CommerceMode;
  add: (productId: string, size: string, quantity?: number) => void;
  setQuantity: (key: string, quantity: number) => void;
  remove: (key: string) => void;
  clear: () => void;
  setCountry: (country: Country) => void;
  setOpen: (open: boolean) => void;
};

const Context = createContext<CartContext | null>(null);

export function useCart(): CartContext {
  const value = useContext(Context);
  if (!value) throw new Error("useCart must be used inside CartProvider");
  return value;
}

export default function CartProvider({
  mode,
  children,
}: {
  mode: CommerceMode;
  children: ReactNode;
}) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (saved && typeof saved === "object") {
        setLines(normaliseCart(saved.lines));
        if (isCountry(saved.country)) setCountry(saved.country);
      }
    } catch {
      // Unreadable or blocked storage: start with an empty bag.
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ lines, country }));
    } catch {
      // Private browsing can refuse writes; the bag still works for this visit.
    }
  }, [lines, country, ready]);

  const add = useCallback((productId: string, size: string, quantity = 1) => {
    setLines((current) => {
      const key = lineKey({ productId, size });
      const existing = current.find((line) => lineKey(line) === key);
      if (!existing) return [...current, { productId, size, quantity }];
      return current.map((line) =>
        lineKey(line) === key
          ? {
              ...line,
              quantity: Math.min(MAX_LINE_QUANTITY, line.quantity + quantity),
            }
          : line,
      );
    });
  }, []);
  const setQuantity = useCallback((key: string, quantity: number) => {
    setLines((current) =>
      quantity < 1
        ? current.filter((line) => lineKey(line) !== key)
        : current.map((line) =>
            lineKey(line) === key
              ? { ...line, quantity: Math.min(MAX_LINE_QUANTITY, quantity) }
              : line,
          ),
    );
  }, []);
  const remove = useCallback(
    (key: string) =>
      setLines((current) => current.filter((line) => lineKey(line) !== key)),
    [],
  );
  const clear = useCallback(() => setLines([]), []);

  const value = useMemo<CartContext>(
    () => ({
      lines,
      count: lines.reduce((sum, line) => sum + line.quantity, 0),
      country,
      open,
      ready,
      mode,
      add,
      setQuantity,
      remove,
      clear,
      setCountry,
      setOpen,
    }),
    [lines, country, open, ready, mode, add, setQuantity, remove, clear],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
