import Link from "next/link";
import { linkClass } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg py-8">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mb-4 mt-2 text-slate-600">It may not exist, or you may not have access to it.</p>
      <Link href="/" className={linkClass}>Go to the overview</Link>
    </div>
  );
}
