import "server-only";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { Bill } from "@/lib/models";
import { todayKey } from "@/lib/time";

/**
 * USD → INR exchange rate (rupees per dollar) from the European Central Bank reference rates, served by the free
 * Frankfurter API (no key, no personal data sent). `date` asks for that day's rate (weekends and holidays give the
 * previous business day); today, future days and no date give the latest. Cached per day in the isolate.
 */
const cache = new Map<string, { rate: number; at: number }>();
const TTL_MS = 6 * 3_600_000;

export async function liveUsdInrRate(date?: string): Promise<number | null> {
  const day = date && date < todayKey() ? date : "latest";
  const hit = cache.get(day);
  if (hit && (day !== "latest" || Date.now() - hit.at < TTL_MS)) return hit.rate;
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/${day}?base=USD&symbols=INR`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const rate = Number(((await res.json()) as { rates?: { INR?: number } }).rates?.INR);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    cache.set(day, { rate, at: Date.now() });
    return rate;
  } catch {
    return null;
  }
}

/** The rate on the most recently dated USD bill, used when the live rate cannot be fetched. */
export async function lastUsedUsdRate(): Promise<number | null> {
  const [row] = await db()
    .select({ rate: Bill.rate })
    .from(Bill)
    .where(and(eq(Bill.currency, "USD"), isNotNull(Bill.rate)))
    .orderBy(desc(Bill.date), desc(Bill.updatedAt))
    .limit(1);
  return row?.rate ?? null;
}

/** Live rate for the day, else the last rate used on a bill, else null (the person types one). */
export async function usdInrRate(date?: string): Promise<{ rate: number; source: "live" | "last" } | null> {
  const live = await liveUsdInrRate(date);
  if (live) return { rate: live, source: "live" };
  const last = await lastUsedUsdRate();
  return last ? { rate: last, source: "last" } : null;
}
