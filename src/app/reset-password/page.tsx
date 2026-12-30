import Link from "next/link";
import { validateResetToken } from "@/lib/workflow";
import { Logo } from "@/components/Shell";
import { ResetForm } from "./ResetForm";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const user = await validateResetToken(token);
  return (
    <main className="page-glow mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-8 flex flex-col items-center text-center">
        <Logo size={48} />
        <h1 className="mt-4 text-2xl font-semibold tracking-wide">FIRM</h1>
        <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-slate-500">Fleet exit cycle</p>
        <p className="mt-1 text-sm text-slate-500">Sanghvi Movers Limited</p>
      </div>
      <div className="card p-6 shadow-sm">
        {user && token ? (
          <>
            <h2 className="text-base font-semibold text-slate-900">Set your password</h2>
            <p className="mt-1 text-xs text-slate-500">Hello {user.name} ({user.email}). Choose your own password to activate your FIRM account.</p>
            <div className="mt-5"><ResetForm token={token} /></div>
          </>
        ) : (
          <div className="space-y-3 text-center">
            <h2 className="text-base font-semibold text-slate-900">Link unavailable</h2>
            <p className="text-sm text-slate-600">This password reset link is invalid, has expired, or has already been used. Ask your FIRM administrator to send a new invitation.</p>
            <Link href="/login" className="btn-secondary inline-block w-full">Go to sign in</Link>
          </div>
        )}
      </div>
    </main>
  );
}
