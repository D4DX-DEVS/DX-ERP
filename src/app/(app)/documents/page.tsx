import Link from "next/link";
import { asc } from "drizzle-orm";
import { FileCog, FileText, Quote } from "lucide-react";
import { requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { DocClause, DocTemplate } from "@/lib/models";
import { param, type SearchParams } from "@/lib/query";
import { fmtDate } from "@/lib/time";
import { ActionButton } from "@/components/ui/actions";
import { Card } from "@/components/ui/card";
import { Tag } from "@/components/ui/chip";
import { Alert, EmptyState, PageBody, PageHeader } from "@/components/ui/page";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyRow, TableWrap, THead, Th, Td, Tr } from "@/components/ui/table";
import { addStarterSet } from "./actions";
import { ClauseDialog, NewTemplateDialog } from "./document-dialogs";

export const metadata = { title: "Document templates" };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePagePermission("documents.templates");
  const tab = param(await searchParams, "tab") === "clauses" ? "clauses" : "templates";
  const [templates, clauses] = await Promise.all([
    db().select().from(DocTemplate).orderBy(asc(DocTemplate.status), asc(DocTemplate.name)).limit(200),
    db().select().from(DocClause).orderBy(asc(DocClause.title)).limit(200),
  ]);
  /** Templates (by name) that include a clause, so people can see what a change affects. */
  const usedIn = (key: string) => templates.filter((t) => t.status === "active" && `${t.body}${t.draft ?? ""}`.includes(`{{clause.${key}}}`)).map((t) => t.name);
  const starter =
    templates.length === 0 || clauses.length === 0 ? (
      <ActionButton variant="secondary" action={addStarterSet} confirm="Adds an AMC quotation, an AMC agreement and seven common clauses as drafts. They are generic: have them reviewed before you publish them.">
        Add starter set
      </ActionButton>
    ) : null;

  return (
    <PageBody>
      <PageHeader
        overline="Sales"
        title="Document templates"
        description="The quotation, agreement and policies sent with an AMC. Write each once; every AMC fills in its own client, prices and dates."
        actions={
          <>
            {starter}
            {tab === "templates" ? <NewTemplateDialog /> : <ClauseDialog />}
          </>
        }
      />
      <LinkTabs
        items={[
          { href: "/documents", label: "Templates", icon: <FileText className="size-[18px]" />, active: tab === "templates", count: templates.length },
          { href: "/documents?tab=clauses", label: "Clause library", icon: <Quote className="size-[18px]" />, active: tab === "clauses", count: clauses.length },
        ]}
      />
      <Alert tone="info" title="Have the wording reviewed.">
        Templates and clauses are sent to clients as written. A lawyer should review them before you publish them.
      </Alert>

      {tab === "templates" &&
        (templates.length === 0 ? (
          <Card>
            <EmptyState icon={<FileCog className="size-6" />} title="No templates yet" description="Create one, or add the starter set and adapt it." />
          </Card>
        ) : (
          <Card>
            <TableWrap phone={[1, 3]} tablet={[1, 2, 3, 4]}>
              <THead>
                <Th>Template</Th>
                <Th>Published</Th>
                <Th>Status</Th>
                <Th>Updated</Th>
              </THead>
              <tbody>
                {templates.map((t) => {
                  const unpublished = t.version > 0 && t.draft != null && t.draft !== t.body;
                  return (
                    <Tr key={t._id} href={`/documents/templates/${t._id}`}>
                      <Td>
                        <Link href={`/documents/templates/${t._id}`} className="font-semibold text-ink hover:text-brand-600">
                          {t.name}
                        </Link>
                        {t.defaultForAmc && <span className="block text-xs text-muted">Added to new AMCs</span>}
                      </Td>
                      <Td>
                        {t.version ? `Version ${t.version}` : <span className="text-warning">Not published: open it and click Publish</span>}
                        {unpublished && <span className="block text-xs text-warning">Has changes that are not published yet</span>}
                      </Td>
                      <Td>{t.status === "active" ? <Tag tone="green">Active</Tag> : <Tag tone="gray">Archived</Tag>}</Td>
                      <Td className="whitespace-nowrap">{fmtDate(t.updatedAt)}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        ))}

      {tab === "clauses" && (
        <Card>
          <TableWrap phone={[1, 4]} tablet={[1, 2, 3, 4]}>
            <THead>
              <Th>Clause</Th>
              <Th>Used in</Th>
              <Th>Status</Th>
              <Th align="right">
                <span className="sr-only">Edit</span>
              </Th>
            </THead>
            <tbody>
              {clauses.length === 0 && <EmptyRow colSpan={4}>No clauses yet.</EmptyRow>}
              {clauses.map((c) => (
                <Tr key={c._id}>
                  <Td>
                    <span className="font-semibold text-ink">{c.title}</span>
                    <span className="block text-xs text-muted">Version {c.version}</span>
                  </Td>
                  <Td>{usedIn(c.key).join(", ") || <span className="text-muted">No template yet</span>}</Td>
                  <Td>{c.active ? <Tag tone="green">Active</Tag> : <Tag tone="gray">Inactive</Tag>}</Td>
                  <Td align="right">
                    <ClauseDialog initial={{ id: c._id, key: c.key, title: c.title, body: c.body, active: c.active }} />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
      )}
    </PageBody>
  );
}
