"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { runAction, actionPermission, ActionError, parse, type ActionResult } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { AmcCatalogItem, AmcPackage } from "@/lib/models";
import { inList } from "@/lib/sql";
import { isObjectId, zs } from "@/lib/validation";
import { supportSchema } from "../_lib/schemas";

const packageSchema = z.object({
  name: zs.text("Name", 120),
  description: zs.optText(1000),
  items: z.array(z.object({ catalogItem: zs.id("Item"), quantity: zs.num("Quantity", { min: 0.01, max: 1_000_000 }) })).max(100),
  support: supportSchema,
  active: zs.bool(),
});

/** Add or edit a package: catalog items with quantities plus default support coverage. */
export async function savePackage(id: string | undefined, input: Record<string, unknown>): Promise<ActionResult<{ id: string }>> {
  return runAction(
    async () => {
      const user = await actionPermission("amc.catalog");
      const data = parse(packageSchema, input);
      const ids = [...new Set(data.items.map((i) => i.catalogItem))];
      if (ids.length !== data.items.length) throw new ActionError("An item is listed twice.");
      if (ids.length) {
        const found = await db().select({ id: AmcCatalogItem._id }).from(AmcCatalogItem).where(inList(AmcCatalogItem._id, ids));
        if (found.length !== ids.length) throw new ActionError("A catalog item in this package no longer exists.");
      }
      const fields = { name: data.name, description: data.description ?? null, items: data.items, support: data.support, active: data.active };
      if (id) {
        if (!isObjectId(id)) throw new ActionError("This package no longer exists.");
        const [row] = await db().update(AmcPackage).set(fields).where(eq(AmcPackage._id, id)).returning({ id: AmcPackage._id });
        if (!row) throw new ActionError("This package no longer exists.");
        await audit(user, { action: "update", entity: "amc_package", entityId: id, ref: data.name, summary: `Updated AMC package ${data.name}` });
        return { id };
      }
      const [row] = await db()
        .insert(AmcPackage)
        .values({ ...fields, createdBy: user._id })
        .returning({ id: AmcPackage._id });
      await audit(user, { action: "create", entity: "amc_package", entityId: row.id, ref: data.name, summary: `Added AMC package ${data.name}` });
      return { id: row.id };
    },
    id ? "Package updated" : "Package added",
  );
}

export async function setPackageActive(id: string, active: boolean): Promise<ActionResult<null>> {
  return runAction(
    async () => {
      const user = await actionPermission("amc.catalog");
      if (!isObjectId(id)) throw new ActionError("This package no longer exists.");
      const [row] = await db().update(AmcPackage).set({ active }).where(eq(AmcPackage._id, id)).returning({ name: AmcPackage.name });
      if (!row) throw new ActionError("This package no longer exists.");
      await audit(user, { action: "status", entity: "amc_package", entityId: id, ref: row.name, summary: `${active ? "Reactivated" : "Deactivated"} AMC package ${row.name}` });
      return null;
    },
    active ? "Package reactivated" : "Package deactivated",
  );
}
