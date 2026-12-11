import "server-only";
import type { AppSettings } from "@/lib/config-defaults";
import type { IAmcCatalogItem } from "@/lib/models";
import type { AmcLine } from "@/lib/models/amc";
import type { SupportOptions } from "./support-draft";
import { defaultUnitPrice } from "./pricing";

/** Option lists for the support editor (Settings → AMC defaults). */
export function supportOptions(settings: AppSettings): SupportOptions {
  return { channels: settings.amc.channelOptions, services: settings.amc.serviceOptions, maintenance: settings.amc.maintenanceOptions, exclusions: settings.amc.exclusionOptions };
}

/** A new AMC line from a catalog item, priced at `fxRate` (₹ per $1). */
export function lineFromCatalog(item: IAmcCatalogItem, quantity: number, fxRate: number): AmcLine {
  return {
    catalogItem: item._id,
    name: item.name,
    ...(item.description ? { details: item.description } : {}),
    category: item.category,
    frequency: item.frequency,
    unit: item.unit,
    quantity,
    unitCost: item.cost,
    costCurrency: item.costCurrency,
    markupPercent: item.markupPercent,
    unitPrice: defaultUnitPrice(item.cost, item.costCurrency, fxRate, item.markupPercent, item.sellPrice),
    charging: item.charging,
    ...(item.sac ? { sac: item.sac } : {}),
  };
}
