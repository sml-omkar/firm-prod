"use server";
import { redirect } from "next/navigation";
import { executeApprovalLink } from "@/lib/approval-links";

/** Called from the comment form when an emailed Reject link requires a reason. */
export async function submitApprovalDecision(token: string, formData: FormData) {
  const comment = String(formData.get("comment") ?? "");
  const res = await executeApprovalLink(token, comment);
  if (res.ok) redirect(`/approval/${encodeURIComponent(token)}?done=${res.decision.toLowerCase()}`);
  const msg = res.message
    ?? (res.state === "expired" ? "This link has expired. Ask for a fresh approval email."
      : res.state === "used" ? "This link has already been used."
        : "This approval link is no longer valid.");
  redirect(`/approval/${encodeURIComponent(token)}?error=${encodeURIComponent(msg)}`);
}
