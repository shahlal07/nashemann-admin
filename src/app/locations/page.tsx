import { MapPin, Search, Clock3, Store, ShieldCheck, ExternalLink, UserRound } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/Card";
import { requireSuperAdmin } from "@/lib/authz";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type CustomerProfile = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  created_at: string;
};

type LocationCapture = {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  capturedAt: string;
  orderNumber: string;
  vendorName: string;
};

type CustomerResult = CustomerProfile & {
  locations: LocationCapture[];
};

function parseConsentLocation(value: unknown): Omit<LocationCapture, "capturedAt" | "orderNumber" | "vendorName"> | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const latitude = raw.latitude;
  const longitude = raw.longitude;
  const consentedAt = raw.consented_at;

  // Only display a checkout location when the stored consent timestamp exists.
  if (
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    typeof consentedAt !== "string" ||
    !consentedAt
  ) {
    return null;
  }

  return {
    latitude,
    longitude,
    accuracyM: typeof raw.accuracy_m === "number" && Number.isFinite(raw.accuracy_m)
      ? raw.accuracy_m
      : null,
  };
}

async function findCustomersWithLocations(term: string, actor: string): Promise<CustomerResult[]> {
  const admin = createAdminClient();
  const escaped = term.replace(/[\\%_]/g, "\\$&");
  const pattern = `%${escaped}%`;

  // Search each profile field separately so user input never becomes a raw
  // PostgREST OR expression. Results are merged and deduplicated server-side.
  const [byName, byEmail, byPhone] = await Promise.all([
    admin.from("profiles").select("id, name, email, phone, created_at")
      .eq("role", "customer").ilike("name", pattern)
      .order("created_at", { ascending: false }).limit(30),
    admin.from("profiles").select("id, name, email, phone, created_at")
      .eq("role", "customer").ilike("email", pattern)
      .order("created_at", { ascending: false }).limit(30),
    admin.from("profiles").select("id, name, email, phone, created_at")
      .eq("role", "customer").ilike("phone", pattern)
      .order("created_at", { ascending: false }).limit(30),
  ]);

  for (const result of [byName, byEmail, byPhone]) {
    if (result.error) throw new Error(`Customer search failed: ${result.error.message}`);
  }

  const profilesById = new Map<string, CustomerProfile>();
  for (const profile of [...(byName.data ?? []), ...(byEmail.data ?? []), ...(byPhone.data ?? [])]) {
    profilesById.set(profile.id, profile as CustomerProfile);
  }
  const profiles = Array.from(profilesById.values())
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 30);

  if (profiles.length === 0) {
    const { error: emptyAuditError } = await admin.from("audit_log").insert({
      action: "customer_location_search",
      actor,
      entity: "customer_locations",
      detail: "Customer location directory searched; no customer profiles matched.",
    });
    if (emptyAuditError) throw new Error(`Could not record location search: ${emptyAuditError.message}`);
    return [];
  }

  const customerIds = profiles.map((profile) => profile.id);
  const { data: orders, error: ordersError } = await admin
    .from("orders")
    .select("id, customer_id, vendor_id, order_number, created_at, delivery")
    .in("customer_id", customerIds)
    .order("created_at", { ascending: false })
    .limit(2000);

  if (ordersError) throw new Error(`Could not load checkout locations: ${ordersError.message}`);

  const vendorIds = Array.from(new Set((orders ?? []).map((order) => order.vendor_id).filter(Boolean)));
  const vendorNames = new Map<string, string>();
  if (vendorIds.length > 0) {
    const { data: vendors, error: vendorsError } = await admin
      .from("vendors")
      .select("id, name")
      .in("id", vendorIds);
    if (vendorsError) throw new Error(`Could not load store names: ${vendorsError.message}`);
    for (const vendor of vendors ?? []) vendorNames.set(vendor.id, vendor.name);
  }

  const locationsByCustomer = new Map<string, LocationCapture[]>();
  for (const order of orders ?? []) {
    if (!order.customer_id) continue;
    const delivery = order.delivery as Record<string, unknown> | null;
    const parsed = parseConsentLocation(delivery?.location);
    if (!parsed) continue;

    const captures = locationsByCustomer.get(order.customer_id) ?? [];
    const rawLocation = delivery?.location as Record<string, unknown>;
    captures.push({
      ...parsed,
      capturedAt: String(rawLocation.consented_at),
      orderNumber: order.order_number,
      vendorName: vendorNames.get(order.vendor_id) ?? "Nashemann store",
    });
    locationsByCustomer.set(order.customer_id, captures);
  }

  const results = profiles.map((profile) => ({
    ...profile,
    locations: (locationsByCustomer.get(profile.id) ?? []).slice(0, 10),
  }));

  const captureCount = results.reduce((sum, profile) => sum + profile.locations.length, 0);
  const { error: auditError } = await admin.from("audit_log").insert({
    action: "customer_location_search",
    actor,
    entity: "customer_locations",
    detail: `Customer location directory searched; ${results.length} customer profile(s) returned with ${captureCount} consented checkout location capture(s).`,
  });
  if (auditError) throw new Error(`Could not record location search: ${auditError.message}`);

  return results;
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short" });
}

export default async function CustomerLocationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { user } = await requireSuperAdmin();
  const params = await searchParams;
  const query = (params.q ?? "").trim().slice(0, 100);
  const customers = query.length >= 2 ? await findCustomersWithLocations(query, user.email ?? user.id) : [];
  const captureCount = customers.reduce((sum, customer) => sum + customer.locations.length, 0);

  return (
    <div>
      <PageHeader
        title="Customer locations"
        description="Find a customer and review the locations they explicitly shared during checkout across Nashemann stores."
      />

      <Card className="mb-6">
        <form action="/locations" method="get" className="space-y-3">
          <label htmlFor="customer-location-search" className="block text-sm font-medium text-[var(--text)]">
            Search customer directory
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-solid)] px-3 py-2.5">
              <Search size={17} className="shrink-0 text-[var(--text-faint)]" />
              <input
                id="customer-location-search"
                name="q"
                type="search"
                defaultValue={query}
                placeholder="Name, email address, or phone number"
                autoComplete="off"
                className="w-full bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-faint)]"
              />
            </div>
            <button
              type="submit"
              className="accent-ring inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-black transition hover:brightness-110"
              style={{ background: "var(--accent-gradient)" }}
            >
              <Search size={15} /> Search users
            </button>
          </div>
          <p className="text-xs text-[var(--text-faint)]">Enter at least 2 characters. Search results are limited to 30 customer profiles.</p>
        </form>
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3 py-1.5">
          <UserRound size={13} /> {customers.length} {customers.length === 1 ? "customer" : "customers"}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3 py-1.5">
          <MapPin size={13} /> {captureCount} recorded {captureCount === 1 ? "location" : "locations"}
        </span>
      </div>

      {query.length < 2 ? (
        <Card className="py-10 text-center">
          <MapPin size={26} className="mx-auto mb-3 text-[var(--accent-violet)]" />
          <h2 className="font-display text-base font-semibold text-[var(--text)]">Search for a customer</h2>
          <p className="mx-auto mt-1 max-w-lg text-sm text-[var(--text-muted)]">
            Search by the customer’s name, email, or phone number. Only consented checkout GPS records are shown.
          </p>
        </Card>
      ) : customers.length === 0 ? (
        <Card className="py-10 text-center">
          <Search size={24} className="mx-auto mb-3 text-[var(--text-faint)]" />
          <h2 className="font-display text-base font-semibold text-[var(--text)]">No matching customers</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">Try a different name, email address, or phone number.</p>
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {customers.map((customer) => {
            const latest = customer.locations[0];
            return (
              <Card key={customer.id} className="min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-gradient-soft)] text-[var(--accent-violet-deep)]">
                      <UserRound size={18} />
                    </div>
                    <div className="min-w-0">
                      <h2 className="truncate font-display text-base font-semibold text-[var(--text)]">{customer.name || "Unnamed customer"}</h2>
                      <p className="break-all text-xs text-[var(--text-muted)]">{customer.email || "No email on profile"}</p>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">{customer.phone || "No phone on profile"}</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1 text-[0.68rem] font-medium text-[var(--text-muted)]">
                    {customer.locations.length} {customer.locations.length === 1 ? "capture" : "captures"}
                  </span>
                </div>

                {latest ? (
                  <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface-solid)] p-4">
                    <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--success)]">
                      <ShieldCheck size={14} /> Latest consented checkout location
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <p className="text-[0.65rem] uppercase tracking-wide text-[var(--text-faint)]">Coordinates</p>
                        <p className="mt-1 font-mono text-sm text-[var(--text)]">{latest.latitude.toFixed(6)}, {latest.longitude.toFixed(6)}</p>
                      </div>
                      <div>
                        <p className="text-[0.65rem] uppercase tracking-wide text-[var(--text-faint)]">Shared at checkout</p>
                        <p className="mt-1 flex items-center gap-1.5 text-sm text-[var(--text)]"><Clock3 size={13} /> {formatDate(latest.capturedAt)}</p>
                      </div>
                      <div>
                        <p className="text-[0.65rem] uppercase tracking-wide text-[var(--text-faint)]">Store / order</p>
                        <p className="mt-1 flex items-center gap-1.5 text-sm text-[var(--text)]"><Store size={13} /> {latest.vendorName} · {latest.orderNumber}</p>
                      </div>
                      <div>
                        <p className="text-[0.65rem] uppercase tracking-wide text-[var(--text-faint)]">GPS accuracy</p>
                        <p className="mt-1 text-sm text-[var(--text)]">{latest.accuracyM === null ? "Not provided" : `±${Math.round(latest.accuracyM)} m`}</p>
                      </div>
                    </div>
                    <a
                      href={`https://www.google.com/maps?q=${latest.latitude},${latest.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="accent-ring mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs font-semibold text-[var(--text)] transition hover:bg-[var(--surface-hover)]"
                    >
                      <MapPin size={13} /> Open latest location <ExternalLink size={12} />
                    </a>
                  </div>
                ) : (
                  <div className="mt-5 rounded-xl border border-dashed border-[var(--border-strong)] p-4">
                    <p className="text-sm font-medium text-[var(--text)]">No consented GPS location recorded</p>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                      This customer has no checkout location available in the order records currently stored by Nashemann.
                    </p>
                  </div>
                )}

                {customer.locations.length > 1 && (
                  <details className="mt-4">
                    <summary className="cursor-pointer text-xs font-semibold text-[var(--accent-violet-deep)]">
                      View previous checkout locations ({customer.locations.length - 1})
                    </summary>
                    <div className="mt-3 space-y-2">
                      {customer.locations.slice(1).map((location, index) => (
                        <div key={`${location.orderNumber}-${index}`} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2 text-xs">
                          <div>
                            <p className="text-[var(--text)]">{location.vendorName} · {location.orderNumber}</p>
                            <p className="mt-0.5 text-[var(--text-muted)]">{formatDate(location.capturedAt)}</p>
                          </div>
                          <a
                            href={`https://www.google.com/maps?q=${location.latitude},${location.longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="accent-ring inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-semibold text-[var(--accent-violet-deep)] hover:bg-[var(--surface-hover)]"
                          >
                            Map <ExternalLink size={11} />
                          </a>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <p className="mt-6 flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs leading-relaxed text-[var(--text-muted)]">
        <ShieldCheck size={15} className="mt-0.5 shrink-0 text-[var(--success)]" />
        Privacy: this page shows historical GPS coordinates saved when a customer explicitly consented during checkout. It does not show a live device position, request location permission, or track customers in the background. Access is restricted to Super Admin and each search is recorded in the platform audit log.
      </p>
    </div>
  );
}
