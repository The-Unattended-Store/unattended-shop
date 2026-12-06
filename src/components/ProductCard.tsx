import Link from "next/link";
import {
  formatMoney,
  garmentNoun,
  isAvailable,
  type Product,
} from "@/lib/catalog";
import ProductImage from "./ProductImage";

export default function ProductCard({
  product,
  priority,
}: {
  product: Product;
  priority?: boolean;
}) {
  const soon = !isAvailable(product);
  return (
    <Link className="card" href={`/products/${product.slug}`}>
      <ProductImage
        product={product}
        view="full"
        sizes="(max-width: 600px) 50vw, (max-width: 1000px) 33vw, 360px"
        priority={priority}
      />
      <span className="meta">
        <span className="card-number">
          {product.spec.placement} · No. {product.designNo}
        </span>
        <b>{product.name}</b>
        <span>
          {product.color} {garmentNoun(product)}
        </span>
      </span>
      {soon ? (
        <span className="soon">Coming soon</span>
      ) : (
        <span className="price">{formatMoney(product.price)}</span>
      )}
    </Link>
  );
}
