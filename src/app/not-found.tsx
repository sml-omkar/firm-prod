import Link from "next/link";
export default function NotFound() {
  return <main className="mx-auto max-w-md py-24 text-center"><h1 className="text-xl font-semibold">Not found</h1><p className="mt-2 text-sm text-slate-500">This page doesn&apos;t exist or you don&apos;t have access to it.</p><Link href="/" className="btn-secondary mt-6">Go to My actions</Link></main>;
}
