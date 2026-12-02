import { redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

async function decide(formData: FormData) {
  "use server";
  const id = String(formData.get("authorization_id") || "");
  const approve = formData.get("decision") === "approve";
  if (!id) redirect("/");
  const supabase = await createClient();
  const result = approve
    ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
    : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
  if (result.error || !result.data?.redirect_url) {
    redirect(`/oauth/consent?authorization_id=${encodeURIComponent(id)}&failed=1`);
  }
  redirect(result.data.redirect_url);
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="library-shell relative min-h-screen overflow-hidden">
      <div className="relative grid min-h-screen place-items-center px-4 py-10">
        <section className="relative w-full max-w-md rounded-3xl border border-black/[0.08] bg-[var(--cf-surface)] p-7 shadow-[0_24px_60px_rgba(12,12,12,0.1)]">
          <Brand tone="accent" />
          {children}
        </section>
      </div>
    </main>
  );
}

export default async function ConsentPage({ searchParams }: { searchParams: Promise<{ authorization_id?: string; failed?: string }> }) {
  const { authorization_id: id, failed } = await searchParams;
  if (!id) {
    return (
      <Shell>
        <p className="mt-6 text-sm text-[var(--cf-muted)]">This sign-in link is missing its request. Start the connection again from your AI app.</p>
      </Shell>
    );
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (data && "redirect_url" in data && data.redirect_url) redirect(data.redirect_url);
  if (error || !data || !("client" in data)) {
    return (
      <Shell>
        <p className="mt-6 text-sm text-red-600">This connection request expired or is no longer valid. Start it again from your AI app.</p>
      </Shell>
    );
  }

  const appName = data.client.name || "An AI app";
  return (
    <Shell>
      <h1 className="mt-6 text-3xl font-semibold tracking-[-0.03em] text-[var(--cf-ink)]">Connect {appName}</h1>
      <p className="mt-3 text-sm leading-6 text-[var(--cf-muted)]">
        <strong className="text-[var(--cf-ink)]">{appName}</strong> wants to use your Clickframes account <strong className="text-[var(--cf-ink)]">{data.user.email}</strong>.
      </p>
      <ul className="mt-4 space-y-2 text-sm leading-6 text-[var(--cf-ink)]">
        <li>• See your plan, minutes and projects</li>
        <li>• Create and plan video projects</li>
        <li>• Generate videos, which spends your minutes</li>
      </ul>
      {data.client.uri ? <p className="mt-4 text-xs text-[var(--cf-muted)]">App website: {data.client.uri}</p> : null}
      {failed ? <p className="mt-4 text-sm text-red-600">That didn&apos;t go through. Try again.</p> : null}
      <form action={decide} className="mt-6 flex gap-3">
        <input type="hidden" name="authorization_id" value={id} />
        <button type="submit" name="decision" value="deny" className="min-h-11 flex-1 rounded-2xl border border-black/10 px-4 text-sm font-semibold">
          Deny
        </button>
        <button type="submit" name="decision" value="approve" className="btn-primary min-h-11 flex-1 rounded-2xl bg-[#3d5afe] px-4 text-sm font-semibold text-white">
          Allow
        </button>
      </form>
      <p className="mt-4 text-center text-xs text-[var(--cf-muted)]">You can disconnect it at any time from the AI app.</p>
    </Shell>
  );
}
