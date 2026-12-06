import type { Metadata } from "next";
import Link from "next/link";
import DotText from "@/components/DotText";
import Logo from "@/components/Logo";
import { notFoundMetadata } from "@/lib/page-meta";

export const metadata: Metadata = notFoundMetadata();

export default function NotFound() {
  return (
    <main className="holding">
      <header className="site-header">
        <Logo />
      </header>
      <DotText className="sign small" text="404" scale={2} pad={2} cursor />
      <h1>Nothing here. To be fair, nobody is.</h1>
      <Link className="btn" href="/">
        Back to the shop
      </Link>
    </main>
  );
}
