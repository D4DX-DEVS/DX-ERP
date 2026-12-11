import { ListChecks, Package, Wrench } from "lucide-react";
import { LinkTabs } from "@/components/ui/tabs";

/** AMCs · Cost catalog · Packages. */
export function AmcTabs({ active }: { active: "list" | "catalog" | "packages" }) {
  return (
    <LinkTabs
      items={[
        { href: "/amc", label: "AMCs", icon: <Wrench className="size-[18px]" />, active: active === "list" },
        { href: "/amc/catalog", label: "Cost catalog", icon: <ListChecks className="size-[18px]" />, active: active === "catalog" },
        { href: "/amc/packages", label: "Packages", icon: <Package className="size-[18px]" />, active: active === "packages" },
      ]}
    />
  );
}
