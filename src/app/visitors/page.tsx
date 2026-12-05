import { Activity, Eye, Globe2, MapPin, Monitor, ShieldCheck, Users } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/Card";
import { requireSuperAdmin } from "@/lib/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import { VisitorLiveRefresh } from "./VisitorLiveRefresh";

export const dynamic = "force-dynamic";

type VisitorSession = {
  session_id: string;
  visitor_id: string;
  store_host: string;
  current_path: string;
  referrer_host: string | null;
  country_code: string | null;
  region_code: string | null;
  city: string | null;
  precise_latitude: number | null;
  precise_longitude: number | null;
  precise_accuracy_m: number | null;
  precise_location_captured_at: string | null;
  first_seen: string;
  last_seen: string;
};

function time(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short" });
}
function active(value: string) {
  return Date.now() - new Date(value).getTime() < 120_000;
}

export default async function VisitorsPage() {
  const { user } = await requireSuperAdmin();
  const admin = createAdminClient();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const [sessionsResult, eventsResult] = await Promise.all([
    admin.from("visitor_sessions")
      .select("session_id, visitor_id, store_host, current_path, referrer_host, country_code, region_code, city, precise_latitude, precise_longitude, precise_accuracy_m, precise_location_captured_at, first_seen, last_seen")
      .gte("last_seen", since)
      .order("last_seen", { ascending: false })
      .limit(250),
    admin.from("visitor_events").select("id", { count: "exact", head: true }).gte("created_at", since),
  ]);
  if (sessionsResult.error) throw new Error(`Could not load visitor sessions: ${sessionsResult.error.message}`);
  if (eventsResult.error) throw new Error(`Could not load visitor page views: ${eventsResult.error.message}`);

  const sessions = (sessionsResult.data ?? []) as VisitorSession[];
  const activeSessions = sessions.filter((session) => active(session.last_seen));
  const uniqueVisitors = new Set(sessions.map((session) => session.visitor_id)).size;
  const storeCount = new Set(sessions.map((session) => session.store_host)).size;

  return (
    <div>
      <PageHeader title="Visitor intelligence" description="Consent-based anonymous visitor activity across Nashemann storefronts." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--text-muted)]">Showing the latest 30 days · latest 250 sessions</p>
        <VisitorLiveRefresh />
      </div>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={Activity} label="Active now" value={activeSessions.length.toLocaleString()} />
        <Metric icon={Users} label="Unique visitor IDs shown" value={uniqueVisitors.toLocaleString()} />
        <Metric icon={Eye} label="Page views" value={(eventsResult.count ?? 0).toLocaleString()} />
        <Metric icon={Globe2} label="Stores represented" value={storeCount.toLocaleString()} />
      </div>

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--text)]">Recent visitor sessions</h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">Anonymous IDs only — no attempt is made to identify an unregistered visitor.</p>
          </div>
          <span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--text-muted)]">{sessions.length} sessions</span>
        </div>
        {sessions.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <Monitor size={28} className="mx-auto mb-3 text-[var(--text-faint)]" />
            <h3 className="font-display font-semibold text-[var(--text)]">No consented visitor activity yet</h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-[var(--text-muted)]">Sessions appear after a visitor enables analytics in the storefront cookie settings. Rejecting optional cookies means no analytics session is created.</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {sessions.map((session) => {
              const isActive = active(session.last_seen);
              const place = [session.city, session.region_code, session.country_code].filter(Boolean).join(", ");
              return (
                <div key={session.session_id} className="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] lg:items-center">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${isActive ? "bg-emerald-500" : "bg-slate-400"}`} />
                      <p className="truncate text-sm font-semibold text-[var(--text)]">{session.store_host}</p>
                      {isActive && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[0.65rem] font-semibold text-emerald-600">LIVE</span>}
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-[var(--text-muted)]">Visitor {session.visitor_id.slice(0, 8)} · Session {session.session_id.slice(0, 8)}</p>
                    <p className="mt-1 truncate text-xs text-[var(--text-faint)]">First seen {time(session.first_seen)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]"><Eye size={13} /> Current page</p>
                    <p className="mt-1 truncate text-sm text-[var(--text)]">{session.current_path}</p>
                    <p className="mt-1 truncate text-xs text-[var(--text-faint)]">Referrer: {session.referrer_host ?? "Direct / unavailable"}</p>
                  </div>
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]"><MapPin size={13} /> Approximate location</p>
                    <p className="mt-1 text-sm text-[var(--text)]">{place || "Unavailable"}</p>
                    {session.precise_latitude !== null && session.precise_longitude !== null ? (
                      <div className="mt-2">
                        <p className="text-xs font-medium text-[var(--text)]">Precise GPS · ±{Math.round(session.precise_accuracy_m ?? 0)} m</p>
                        <a className="mt-1 inline-block text-xs font-semibold text-[var(--accent-violet)] underline" href={`https://www.google.com/maps?q=${session.precise_latitude},${session.precise_longitude}`} target="_blank" rel="noreferrer">Open exact coordinates in Maps</a>
                        <p className="mt-1 text-[0.68rem] text-[var(--text-faint)]">Captured {session.precise_location_captured_at ? time(session.precise_location_captured_at) : "time unavailable"}</p>
                      </div>
                    ) : <p className="mt-1 text-xs text-[var(--text-faint)]">Precise GPS not granted</p>}
                    <p className="mt-1 text-xs text-[var(--text-faint)]">Last active {time(session.last_seen)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <p className="mt-5 flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs leading-relaxed text-[var(--text-muted)]">
        <ShieldCheck size={15} className="mt-0.5 shrink-0 text-[var(--success)]" />
        Privacy: visitor analytics runs only after optional analytics consent. Precise GPS is captured only after the visitor chooses Accept all (or enables location in settings) and separately grants the browser location prompt. It is visible only to authorized superadmins here. Approximate network location is shown separately. Raw IP addresses, camera data and device fingerprints are not collected. Checkout GPS remains a separate order-related capture.
      </p>
    </div>
  );
}

function Metric({ icon: Icon, label, value }: { icon: typeof Activity; label: string; value: string }) {
  return (
    <Card className="flex items-center gap-3">
      <div className="rounded-xl bg-[var(--surface-hover)] p-3"><Icon size={18} className="text-[var(--accent-violet)]" /></div>
      <div><p className="text-xs text-[var(--text-muted)]">{label}</p><p className="mt-0.5 font-display text-xl font-semibold text-[var(--text)]">{value}</p></div>
    </Card>
  );
}
