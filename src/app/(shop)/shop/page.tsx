import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ShopListing from "@/components/ShopListing";
import { pageByPath } from "@/lib/page-meta";
import { holdingMode } from "@/lib/site";

export const metadata: Metadata = pageByPath("/shop");

export default function ShopPage() {
  if (holdingMode()) notFound();
  return <ShopListing />;
}
