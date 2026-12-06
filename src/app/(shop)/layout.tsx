import ShopFrame from "@/components/ShopFrame";

export default function ShopLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ShopFrame>{children}</ShopFrame>;
}
