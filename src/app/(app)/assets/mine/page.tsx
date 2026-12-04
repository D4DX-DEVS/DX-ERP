import type { Metadata } from "next";
import Link from "next/link";
import { Laptop } from "lucide-react";
import { and, asc, eq, ne, or, isNull } from "drizzle-orm";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { Asset } from "@/lib/models";
import { jsonHasField } from "@/lib/sql";
import { fmtDate } from "@/lib/time";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatusChip } from "@/components/ui/chip";
import { EmptyState, PageBody, PageHeader } from "@/components/ui/page";

export const metadata: Metadata = { title: "My assets" };

/**
 * The assets a staff member is responsible for — what is issued to them now, with the day and condition it was
 * issued in — and what they held before and returned.
 */
export default async function MyAssetsPage() {
  const user = await requireUser();
  const me = user._id;
  const [current, past] = await Promise.all([
    db()
      .select({ _id: Asset._id, assetNo: Asset.assetNo, name: Asset.name, category: Asset.category, brand: Asset.brand, model: Asset.model, serialNo: Asset.serialNo, condition: Asset.condition, history: Asset.history })
      .from(Asset)
      .where(and(eq(Asset.assignedTo, me), eq(Asset.status, "assigned")))
      .orderBy(asc(Asset.name)),
    db()
      .select({ _id: Asset._id, assetNo: Asset.assetNo, name: Asset.name, category: Asset.category, history: Asset.history })
      .from(Asset)
      .where(and(jsonHasField(Asset.history, "user", me), or(isNull(Asset.assignedTo), ne(Asset.assignedTo, me))))
      .orderBy(asc(Asset.name))
      .limit(100),
  ]);

  // Each spell with an asset: issued (or transferred in) → returned (or transferred / reported lost).
  const spells = past.flatMap((a) => {
    const events = [...a.history].sort((x, y) => new Date(x.at).getTime() - new Date(y.at).getTime());
    const out: { id: string; assetNo: string; name: string; category: string; from?: Date; to?: Date; how: string }[] = [];
    let start: Date | undefined;
    for (const e of events) {
      const mine = e.user === me;
      if (!start) {
        if (mine && (e.action === "issued" || e.action === "transferred")) start = new Date(e.at);
        continue;
      }
      // Holding it: a return, a loss, or a transfer to someone else ends the spell.
      if (e.action === "returned" || e.action === "lost" || (e.action === "transferred" && e.user && !mine)) {
        out.push({ id: a._id, assetNo: a.assetNo, name: a.name, category: a.category, from: start, to: new Date(e.at), how: e.action === "returned" ? "Returned" : e.action === "lost" ? "Reported lost" : "Handed over" });
        start = undefined;
      }
    }
    return out;
  });
  spells.sort((x, y) => (y.to?.getTime() ?? 0) - (x.to?.getTime() ?? 0));

  return (
    <PageBody>
      <PageHeader
        overline="My equipment"
        title="My assets"
        description="Equipment issued to you. Keep it safe and report a fault to the asset manager; return everything before your last working day."
        actions={
          can(user, "assets.view") ? (
            <ButtonLink href="/assets" variant="secondary">
              All assets
            </ButtonLink>
          ) : undefined
        }
      />

      <Card>
        <CardHeader title="With you now" subtitle={current.length ? `${current.length} ${current.length === 1 ? "item" : "items"}` : undefined} />
        {current.length === 0 ? (
          <EmptyState icon={<Laptop className="size-6" />} title="No assets issued to you" description="When the company issues you a laptop, phone or other equipment, it shows here." />
        ) : (
          <CardBody className="pt-0">
            <ul className="flex flex-col">
              {current.map((a) => {
                const issued = [...a.history].reverse().find((h) => h.user === me && (h.action === "issued" || h.action === "transferred"));
                return (
                  <li key={a._id} data-href={`/assets/${a._id}`} className="flex cursor-pointer items-start gap-3 border-t border-line-soft py-3 first:border-t-0">
                    <Laptop className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <Link href={`/assets/${a._id}`} className="block text-sm font-semibold break-words text-ink hover:text-brand-600">
                        {a.name}
                      </Link>
                      <span className="block text-xs text-muted">
                        {[a.assetNo, a.category, [a.brand, a.model].filter(Boolean).join(" "), a.serialNo ? `Serial ${a.serialNo}` : ""].filter(Boolean).join(" · ")}
                      </span>
                      {issued && <span className="block text-xs text-ink-2">Issued {fmtDate(issued.at)}{issued.byName ? ` by ${issued.byName}` : ""}</span>}
                    </div>
                    <StatusChip domain="assetCondition" value={a.condition} size="sm" />
                  </li>
                );
              })}
            </ul>
          </CardBody>
        )}
      </Card>

      <Card>
        <CardHeader title="Held before" />
        <CardBody className="pt-0">
          {spells.length === 0 ? (
            <p className="text-[13px] text-muted">Nothing returned yet.</p>
          ) : (
            <ul className="flex flex-col">
              {spells.map((s, i) => (
                <li key={`${s.id}-${i}`} className="flex items-start justify-between gap-3 border-t border-line-soft py-2.5 text-[13px] first:border-t-0">
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">{s.name}</span>
                    <span className="block text-xs text-muted">
                      {s.assetNo} · {s.category} · {fmtDate(s.from)} – {fmtDate(s.to)}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-ink-2">{s.how}</span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </PageBody>
  );
}
