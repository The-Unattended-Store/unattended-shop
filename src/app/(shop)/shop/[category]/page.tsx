import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ShopListing from "@/components/ShopListing";
import { CATEGORIES, categorySlug } from "@/lib/catalog";
import { categoryMetadata } from "@/lib/page-meta";
import { holdingMode } from "@/lib/site";

type CategoryPageProps = { params: Promise<{ category: string }> };

// Only categories with something on the site exist; anything else is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return CATEGORIES.map((category) => ({ category: categorySlug(category) }));
}

const find = (slug: string) =>
  CATEGORIES.find((category) => categorySlug(category) === slug);

export async function generateMetadata({
  params,
}: CategoryPageProps): Promise<Metadata> {
  const category = find((await params).category);
  if (!category) return {};
  return categoryMetadata(category);
}

export default async function CategoryPage({ params }: CategoryPageProps) {
  const category = find((await params).category);
  if (!category || holdingMode()) notFound();
  return <ShopListing category={category} />;
}
