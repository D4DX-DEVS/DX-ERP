import { Lock } from "lucide-react";
import { eq } from "drizzle-orm";
import { can } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { inr } from "@/lib/format";
import { User } from "@/lib/models";
import { fmtDate } from "@/lib/time";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Tag } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/page";
import { EmptyRow, Td, Th, THead, TableWrap, Tr } from "@/components/ui/table";
import { ReviseSalaryButton } from "../../_components/salary-dialogs";
import { defaultPayKind, payKindLabel, payOf, salaryTotals } from "../../_lib/constants";
import type { TabProps } from "./types";

function Line({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 text-[13px] ${strong ? "border-t border-line-soft pt-2.5 text-sm font-semibold text-ink" : muted ? "text-muted" : "text-ink"}`}>
      <span className={strong ? "" : "text-muted"}>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

/** Pay (salary or stipend) + revision history. Only rendered for staff.confidential. */
export async function SalaryTab({ user, person, access, today }: TabProps) {
  const [data] = await db()
    .select({ salary: User.salary, salaryHistory: User.salaryHistory, internship: User.internship, workType: User.workType })
    .from(User)
    .where(eq(User._id, person._id))
    .limit(1);
  const salary = data?.salary;
  const pay = payOf(salary);
  const history = [...(data?.salaryHistory ?? [])].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  // Stipend changes recorded before pay was unified (kept read-only).
  const stipendHistory = [...(data?.internship?.stipendHistory ?? [])].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  const canRevise = can(user, "staff.edit") && !access.isSelf;
  const id = person._id;
  const totals = salary && pay.kind && pay.kind !== "unpaid" ? salaryTotals(salary) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader
            title="Pay"
            action={
              <Tag tone="gray" className="gap-1 bg-navy text-white">
                <Lock className="size-3" /> Restricted
              </Tag>
            }
          />
          <CardBody className="flex flex-col gap-2.5">
            {pay.kind === "unpaid" ? (
              <>
                <Line label="Paid as" value="Unpaid" />
                <p className="text-xs text-muted">Not included in payroll runs.</p>
              </>
            ) : salary && totals && pay.kind ? (
              <>
                <Line label="Paid as" value={payKindLabel(pay.kind)} />
                <Line label={pay.kind === "stipend" ? "Stipend" : "Basic"} value={inr(salary.basic)} />
                {salary.allowances.map((l, i) => (
                  <Line key={`a${i}`} label={l.name} value={inr(l.amount)} />
                ))}
                <Line label="Gross / month" value={inr(totals.gross)} strong />
                <Line label="Annual" value={inr(totals.gross * 12)} muted />
                {salary.deductions.map((l, i) => (
                  <Line key={`d${i}`} label={`− ${l.name}`} value={inr(l.amount)} muted />
                ))}
                {salary.deductions.length > 0 && <Line label="Net / month" value={inr(totals.net)} strong />}
                <p className="text-xs text-muted">{salary.effectiveFrom ? `Effective from ${fmtDate(salary.effectiveFrom)}` : "Current pay"} · visible to HR, Finance and Management</p>
              </>
            ) : (
              <EmptyState title="Pay not set" description="Set the salary or stipend to include this person in payroll runs." className="py-6" />
            )}
            {canRevise && (
              <div className="pt-1">
                <ReviseSalaryButton
                  userId={id}
                  defaultKind={defaultPayKind(data?.workType ?? "permanent")}
                  salary={salary && pay.kind ? { kind: pay.kind, basic: salary.basic, allowances: salary.allowances, deductions: salary.deductions } : undefined}
                  today={today}
                />
              </div>
            )}
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Pay revision history" />
          <TableWrap phone={[1, 4]} tablet={[1, 2, 4, 5, 7]}>
            <THead>
              <Th>Effective</Th>
              <Th>Paid as</Th>
              <Th align="right">Basic / stipend</Th>
              <Th align="right">Gross</Th>
              <Th align="right">Net</Th>
              <Th>Note</Th>
              <Th>Revised by</Th>
            </THead>
            <tbody>
              {history.length === 0 && <EmptyRow colSpan={7}>No revisions recorded.</EmptyRow>}
              {history.map((h, i) => {
                const t = salaryTotals(h);
                const kind = payOf(h).kind;
                return (
                  <Tr key={h._id ?? i}>
                    <Td className="whitespace-nowrap">{fmtDate(h.effectiveFrom ?? h.at)}</Td>
                    <Td>{payKindLabel(kind)}</Td>
                    <Td align="right">{kind === "unpaid" ? "—" : inr(h.basic)}</Td>
                    <Td align="right">{kind === "unpaid" ? "—" : inr(t.gross)}</Td>
                    <Td align="right">{kind === "unpaid" ? "—" : inr(t.net)}</Td>
                    <Td className="text-ink-2">{h.note ?? "—"}</Td>
                    <Td className="whitespace-nowrap text-ink-2">
                      {h.byName ?? "—"} <span className="text-xs text-muted">· {fmtDate(h.at)}</span>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Card>
      </div>

      {stipendHistory.length > 0 && (
        <Card>
          <CardHeader title="Earlier stipend changes" />
          <TableWrap phone={[1, 2]} tablet={[1, 2, 3, 4]}>
            <THead>
              <Th>Effective</Th>
              <Th align="right">Amount</Th>
              <Th>Note</Th>
              <Th>Recorded</Th>
            </THead>
            <tbody>
              {stipendHistory.map((h, i) => (
                <Tr key={h._id ?? i}>
                  <Td className="whitespace-nowrap">{fmtDate(h.effectiveFrom ?? h.at)}</Td>
                  <Td align="right">{inr(h.amount)}</Td>
                  <Td className="text-ink-2">{h.note ?? "—"}</Td>
                  <Td className="whitespace-nowrap text-ink-2">{fmtDate(h.at)}</Td>
                </Tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
      )}
    </div>
  );
}
