import { createClient } from "@/lib/supabase/server";
import type { ProductConfig } from "@/lib/pricing";
import type { PlaceholderDef } from "@/lib/designer";
import ProductForm from "./ProductForm";
import TemplateForm from "./TemplateForm";

export default async function ProductsAdmin() {
  const sb = await createClient(); // RLS: admins can read inactive products too
  const { data } = await sb.from("products").select("id,name,is_active,config,divisions(name)").order("name")
    .returns<{ id: string; name: string; is_active: boolean; config: ProductConfig; divisions: { name: string } | null }[]>();

  const { data: tpls } = await sb.from("templates").select("id,product_id,name,bleed_mm,dpi,placeholders")
    .returns<{ id: string; product_id: string; name: string; bleed_mm: number; dpi: number; placeholders: PlaceholderDef[] }[]>();

  return (
    <div>
      <h1 className="font-display text-3xl font-bold">Products</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        One product models every size, material and quantity, so there is no per-size SKU list to maintain. Change the pricing
        rules here and every calculator and checkout picks them up. Existing orders keep the price they were paid at.
      </p>
      <div className="mt-6 space-y-4">
        {data?.map((p) => (
          <div key={p.id} className="space-y-2">
            <ProductForm id={p.id} name={`${p.name} · ${p.divisions?.name ?? ""}`} active={p.is_active} pricing={p.config.pricing} />
            {tpls?.filter((t) => t.product_id === p.id).map((t) => (
              <TemplateForm key={t.id} id={t.id} name={t.name} bleed={Number(t.bleed_mm)} dpi={t.dpi} placeholders={t.placeholders} />
            ))}
          </div>
        ))}
        {!data?.length && <p className="rounded-xl border border-dashed border-line p-6 text-sm text-muted">No products yet — run supabase/seed.sql.</p>}
      </div>
    </div>
  );
}
