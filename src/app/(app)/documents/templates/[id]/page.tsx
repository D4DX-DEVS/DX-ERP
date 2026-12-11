import { asc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { DocClause, DocTemplate } from "@/lib/models";
import { isObjectId } from "@/lib/validation";
import { Tag } from "@/components/ui/chip";
import { Alert, PageBody, PageHeader } from "@/components/ui/page";
import { TemplateEditor } from "./template-editor";

export const metadata = { title: "Edit template" };

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission("documents.templates");
  const { id } = await params;
  if (!isObjectId(id)) notFound();
  const [[t], clauses] = await Promise.all([
    db().select().from(DocTemplate).where(eq(DocTemplate._id, id)).limit(1),
    db().select({ key: DocClause.key, title: DocClause.title, body: DocClause.body, active: DocClause.active }).from(DocClause).orderBy(asc(DocClause.title)),
  ]);
  if (!t) notFound();
  const draft = t.draft ?? t.body;
  const unpublished = t.version > 0 && draft !== t.body;

  return (
    <PageBody className="max-w-7xl">
      <PageHeader
        back={{ href: "/documents", label: "Document templates" }}
        title={t.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {t.version ? <Tag tone="blue">Published v{t.version}</Tag> : <Tag tone="gray">Not published</Tag>}
            {t.status === "archived" && <Tag tone="gray">Archived</Tag>}
          </span>
        }
      />
      {unpublished && <Alert tone="warning" title="Unpublished changes.">New AMC documents use version {t.version} until you publish.</Alert>}
      <TemplateEditor id={t._id} name={t.name} draft={draft} defaultForAmc={t.defaultForAmc} archived={t.status === "archived"} clauses={clauses} />
    </PageBody>
  );
}
