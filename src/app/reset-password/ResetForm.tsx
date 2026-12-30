"use client";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { resetPasswordWithTokenAction } from "../actions";

export function ResetForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPasswordWithTokenAction, null);
  const [confirm, setConfirm] = useState("");
  const [mismatch, setMismatch] = useState(false);
  return (
    <form
      action={(f) => {
        const pw = String(f.get("password") ?? "");
        if (pw !== confirm) { setMismatch(true); return; }
        setMismatch(false);
        return action(f);
      }}
      className="space-y-4"
    >
      <input type="hidden" name="token" value={token} />
      <label className="field"><span>New password (10+ characters)</span><input name="password" type="password" required minLength={10} autoComplete="new-password" /></label>
      <label className="field"><span>Confirm new password</span><input name="confirm" type="password" required minLength={10} autoComplete="new-password" value={confirm} onChange={(e) => { setConfirm(e.target.value); setMismatch(false); }} /></label>
      {mismatch && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">The two passwords don&apos;t match.</p>}
      {state?.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok ? (
        <div role="status" className="space-y-3">
          <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.ok}</p>
          <a href="/login" className="btn-primary block w-full text-center">Go to sign in</a>
        </div>
      ) : <Btn />}
    </form>
  );
}
function Btn() { const { pending } = useFormStatus(); return <button className="btn-primary w-full" disabled={pending}>{pending ? "Saving…" : "Set password"}</button>; }
