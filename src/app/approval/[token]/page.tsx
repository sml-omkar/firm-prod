// Opened from the Approve / Reject buttons in an action email. No sign-in required:
// the single-use, expiring token is the capability, scoped to one person, role and decision.
import Link from "next/link";
import { redirect } from "next/navigation";
import { approvalLinkState, executeApprovalLink, lookupApprovalToken, APPROVAL_LINK_HOURS } from "@/lib/approval-links";
import { ALERT_TEMPLATE_BY_KEY, alertFacts, approvalNeedsComment, type AlertCrane } from "@/lib/alert-templates";
import { alertContext } from "@/lib/alerts";
import { ROLE_LABEL } from "@/lib/roles";
import { STAGE_LABEL, type Stage } from "@/lib/stages";
import { fmtDateTime } from "@/lib/format";
import { submitApprovalDecision } from "../actions";

export const dynamic = "force-dynamic";

type Crane = Parameters<typeof alertContext>[0];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl items-center px-4 py-10">
      <div className="w-full">{children}</div>
    </main>
  );
}

function Tag({ approved }: { approved: boolean }) {
  return approved ? (
    <span className="inline-flex items-center gap-2 rounded-full bg-emerald-100 px-4 py-1.5 text-sm font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-300">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-xs text-white">✓</span>
      You have approved
    </span>
  ) : (
    <span className="inline-flex items-center gap-2 rounded-full bg-red-100 px-4 py-1.5 text-sm font-semibold text-red-800 ring-1 ring-inset ring-red-300">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-xs text-white">✕</span>
      You have rejected
    </span>
  );
}

function CraneSummary({ lookup }: { lookup: NonNullable<Awaited<ReturnType<typeof lookupApprovalToken>>> }) {
  const { crane: c, actor, templateKey } = lookup;
  const template = ALERT_TEMPLATE_BY_KEY.get(templateKey);
  return (
    <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Crane details</p>
      <p className="mt-1.5 text-base font-semibold text-slate-900">{c.equipmentId} · {c.make} {c.model}</p>
      <p className="text-slate-600">{Number(c.capacityT)} T {c.craneType} · {STAGE_LABEL[c.stage as Stage] ?? c.stage}</p>
      <p className="mt-2 text-xs text-slate-500">Decision as: {ROLE_LABEL[actor.role]} · {actor.name} · {template?.name ?? templateKey}</p>
    </div>
  );
}

async function CraneFacts({ lookup }: { lookup: NonNullable<Awaited<ReturnType<typeof lookupApprovalToken>>> }) {
  const ctx = await alertContext(lookup.crane as Crane);
  const template = ALERT_TEMPLATE_BY_KEY.get(lookup.templateKey);
  const { status, facts } = template
    ? alertFacts(lookup.crane as unknown as AlertCrane, lookup.actor.role, template, ctx)
    : { status: "", facts: [] as string[] };
  return (
    <>
      <CraneSummary lookup={lookup} />
      {status && <p className="mt-3 text-sm text-slate-600">Status: {status}</p>}
      {facts.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {facts.map((f) => <li key={f}>{f}</li>)}
        </ul>
      )}
    </>
  );
}

export default async function ApprovalLinkPage({
  params, searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const lookup = await lookupApprovalToken(token);
  if (!lookup) {
    return <Shell><div className="card p-6 text-center">
      <h1 className="text-lg font-semibold text-slate-900">Approval link unavailable</h1>
      <p className="mt-2 text-sm text-slate-600">This link is invalid or has expired. Request a fresh approval email from FIRM.</p>
      <p className="mt-5"><Link href="/login" className="btn-primary">Go to FIRM sign in</Link></p>
    </div></Shell>;
  }

  const expectedDone = lookup.decision === "APPROVE" ? "approved" : "rejected";
  // After a decision (including one completed with a comment), show the green / red outcome screen.
  if (sp.done === expectedDone) {
    return <Shell><div className="card p-6">
      <Tag approved={lookup.decision === "APPROVE"} />
      <h1 className="mt-4 text-2xl font-semibold text-slate-900">
        {lookup.decision === "APPROVE" ? "Approval recorded" : "Rejection recorded"}
      </h1>
      <p className="mt-1 text-sm text-slate-600">
        {lookup.decision === "APPROVE"
          ? "Your approval has been saved in FIRM and the crane has moved to the next step."
          : "Your rejection and comment have been saved in FIRM. The crane has gone back for rework."}
      </p>
      <CraneFacts lookup={lookup} />
      <p className="mt-5 text-xs text-slate-500">Recorded by {lookup.actor.name} ({ROLE_LABEL[lookup.actor.role]}) · {fmtDateTime(new Date())}</p>
      <p className="mt-4"><Link href="/cranes" className="text-sm font-medium text-brand hover:underline">Open FIRM →</Link></p>
    </div></Shell>;
  }

  const state = approvalLinkState(lookup);
  if (state !== "valid") {
    const text = state === "used" ? "This approval link has already been used."
      : state === "expired" ? `This approval link expired after ${APPROVAL_LINK_HOURS} hours.`
        : "This decision is no longer waiting for you – it may already have been handled.";
    return <Shell><div className="card p-6 text-center">
      <h1 className="text-lg font-semibold text-slate-900">Link no longer active</h1>
      <p className="mt-2 text-sm text-slate-600">{text}</p>
      <p className="mt-5"><Link href="/login" className="btn-primary">Go to FIRM sign in</Link></p>
    </div></Shell>;
  }

  const error = typeof sp.error === "string" ? sp.error : null;

  // Rejections need a comment per the workflow rules: ask for it here before deciding.
  if (approvalNeedsComment(lookup.decision)) {
    return <Shell><div className="card p-6">
      <span className="inline-flex items-center gap-2 rounded-full bg-red-50 px-4 py-1.5 text-sm font-semibold text-red-800 ring-1 ring-inset ring-red-200">
        Rejection needs a comment
      </span>
      <h1 className="mt-4 text-xl font-semibold text-slate-900">Reject this crane?</h1>
      <p className="mt-1 text-sm text-slate-600">FIRM requires a reason before a rejection can be recorded.</p>
      <CraneFacts lookup={lookup} />
      {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-inset ring-red-200">{error}</p>}
      <form action={submitApprovalDecision.bind(null, token)} className="mt-5 space-y-3">
        <label className="block text-sm font-medium text-slate-800" htmlFor="comment">Reason for rejecting (at least 5 characters)</label>
        <textarea id="comment" name="comment" required minLength={5} maxLength={500} rows={4}
          placeholder="Write why you are rejecting this decision…"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20" />
        <button type="submit" className="w-full rounded-lg bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800">
          Confirm rejection
        </button>
      </form>
    </div></Shell>;
  }

  // Approvals without a required comment complete on the single click from the email,
  // then redirect to a stable green confirmation URL (safe to refresh).
  const res = await executeApprovalLink(token);
  if (!res.ok) {
    return <Shell><div className="card p-6 text-center">
      <h1 className="text-lg font-semibold text-slate-900">Could not record this approval</h1>
      <p className="mt-2 text-sm text-slate-600">{res.message ?? "This link is no longer valid."}</p>
      <p className="mt-5"><Link href="/login" className="btn-primary">Go to FIRM sign in</Link></p>
    </div></Shell>;
  }
  redirect(`/approval/${encodeURIComponent(token)}?done=approved`);
}
