"use server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { runAction, actionPermission, ActionError, parse, type ActionResult } from "@/lib/actions";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { AmcCatalogItem } from "@/lib/models";
import { isObjectId, zs } from "@/lib/validation";
import { CHARGING, FREQUENCIES } from "../_lib/schemas";

const itemSchema = z.object({
  name: zs.text("Name", 200),
  description: zs.optText(1000),
  category: zs.text("Category", 100),
  frequency: z.enum(FREQUENCIES),
  unit: zs.text("Unit", 40),
  cost: zs.num("Cost", { min: 0, max: 100_000_000 }),
  costCurrency: z.enum(["INR", "USD"]),
  markupPercent: zs.num("Markup", { min: -100, max: 10_000 }),
  sellPrice: zs.optNum({ min: 0, max: 100_000_000 }),
  charging: z.enum(CHARGING),
  sac: zs.optText(20),
  level: z.enum(["mandatory", "recommended", "optional"]),
  quantityQuestion: zs.optText(200),
  noteQuestion: zs.optText(200),
  active: zs.bool(),
});

/** Add or edit a cost catalog item. Costs stay out of the audit trail (`audit.view` does not imply `amc.costs`). */
export async function saveCatalogItem(id: string | undefined, input: Record<string, unknown>): Promise<ActionResult<{ id: string }>> {
  return runAction(
    async () => {
      const user = await actionPermission("amc.catalog");
      const data = parse(itemSchema, input);
      if (data.frequency === "per_use" && (data.charging === "included" || data.charging === "pass_through")) {
        throw new ActionError("Per-use items are not part of the fixed fee.", { charging: "Choose “Billed at actuals” or “Client pays the vendor”" });
      }
      const fields = {
        ...data,
        description: data.description ?? null,
        sellPrice: data.sellPrice ?? null,
        sac: data.sac ?? null,
        quantityQuestion: data.quantityQuestion ?? null,
        noteQuestion: data.noteQuestion ?? null,
      };
      if (id) {
        if (!isObjectId(id)) throw new ActionError("This item no longer exists.");
        const [row] = await db().update(AmcCatalogItem).set(fields).where(eq(AmcCatalogItem._id, id)).returning({ id: AmcCatalogItem._id });
        if (!row) throw new ActionError("This item no longer exists.");
        await audit(user, { action: "update", entity: "amc_catalog_item", entityId: id, ref: data.name, summary: `Updated AMC catalog item ${data.name}` });
        return { id };
      }
      const [row] = await db()
        .insert(AmcCatalogItem)
        .values({ ...fields, createdBy: user._id })
        .returning({ id: AmcCatalogItem._id });
      await audit(user, { action: "create", entity: "amc_catalog_item", entityId: row.id, ref: data.name, summary: `Added AMC catalog item ${data.name}` });
      return { id: row.id };
    },
    id ? "Item updated" : "Item added",
  );
}

export async function setCatalogItemActive(id: string, active: boolean): Promise<ActionResult<null>> {
  return runAction(
    async () => {
      const user = await actionPermission("amc.catalog");
      if (!isObjectId(id)) throw new ActionError("This item no longer exists.");
      const [row] = await db().update(AmcCatalogItem).set({ active }).where(eq(AmcCatalogItem._id, id)).returning({ name: AmcCatalogItem.name });
      if (!row) throw new ActionError("This item no longer exists.");
      await audit(user, { action: "status", entity: "amc_catalog_item", entityId: id, ref: row.name, summary: `${active ? "Reactivated" : "Deactivated"} AMC catalog item ${row.name}` });
      return null;
    },
    active ? "Item reactivated" : "Item deactivated",
  );
}
