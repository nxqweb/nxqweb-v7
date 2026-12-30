// "Talk to add products" on the Products page. OFF until the owner says yes to showing it and to the site deploy it needs.
// It needs no migration, no key and no function: products are saved with the same function as the normal form, always as new private drafts.
import { payloadFromTalk, type TalkedProduct } from "./productTalk.ts";

export const talkToAddOn = false;
// The smart (AI) sorter behind the same box, free for clients with a monthly cap (owner decision 2026-12-22). Migration 327 (the cap) is applied to staging. OFF until the function
// sort-spoken-products is deployed and switched on and the AI key exists (docs/drafts/functions/sort-spoken-products/README.md). While off, and whenever it cannot answer, the simple sorter does the work.
export const smartSortOn = false;

export type TalkCategory = { id: string; name: string };
export type TalkGateway = {
  categories: () => Promise<TalkCategory[]>;
  addCategory: (name: string) => Promise<string | null>; // the new category's id
  saveProduct: (payload: ReturnType<typeof payloadFromTalk>) => Promise<{ id: string } | { error: string }>;
  setCategory: (productId: string, categoryId: string) => Promise<boolean>;
};
type Rpc = { rpc: (name: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }> };

const idFrom = (value: unknown): string => (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string" ? (value as { id: string }).id : "");

export function createTalkGateway(client: Rpc): TalkGateway {
  return {
    async categories() {
      const result = await client.rpc("get_my_commerce_categories");
      if (result.error || !Array.isArray(result.data)) return [];
      return result.data.filter((row): row is TalkCategory => Boolean(idFrom(row)) && typeof (row as { name?: unknown }).name === "string").map(({ id, name }) => ({ id, name }));
    },
    async addCategory(name) {
      const result = await client.rpc("save_my_commerce_category", { category_payload: { name } });
      return result.error ? null : idFrom(result.data) || null;
    },
    async saveProduct(payload) {
      const result = await client.rpc("save_my_commerce_product", { product_payload: payload });
      if (result.error) return { error: friendlySaveError(result.error.message) };
      const id = idFrom(result.data);
      return id ? { id } : { error: friendlySaveError("") };
    },
    async setCategory(productId, categoryId) {
      const result = await client.rpc("assign_my_commerce_product_category", { product_uuid: productId, category_uuid: categoryId });
      return !result.error;
    },
  };
}

// Only the server's own known sentence is put into plain words; anything else gets the general line, never the raw text.
export function friendlySaveError(message: unknown): string {
  const limit = typeof message === "string" ? message.match(/Monthly Commerce product limit reached \((\d+)\)/i) : null;
  if (limit) return `Your plan allows ${limit[1]} new products a month and you have reached that. Your words are still here, so you can save the rest next month.`;
  return "This one could not be saved. Nothing was lost, please try again.";
}

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Saves one product and puts it in its category. A category problem never undoes a saved product, it is only reported.
export async function saveTalkedProduct(gateway: TalkGateway, product: TalkedProduct, categories: TalkCategory[]): Promise<{ id: string; categories: TalkCategory[]; note: string } | { error: string }> {
  let saved: Awaited<ReturnType<TalkGateway["saveProduct"]>>;
  try { saved = await gateway.saveProduct(payloadFromTalk(product)); } catch { return { error: friendlySaveError("") }; }
  if ("error" in saved) return saved;
  const wanted = product.category.trim();
  if (!wanted) return { id: saved.id, categories, note: "" };
  const failed = { id: saved.id, categories, note: `Saved, but not put in the category "${wanted}". You can pick it on the Catalog page.` };
  try {
    let known = categories;
    let category = known.find((item) => sameName(item.name, wanted));
    if (!category) {
      const id = await gateway.addCategory(wanted);
      if (!id) return failed;
      category = { id, name: wanted };
      known = [...known, category];
    }
    return (await gateway.setCategory(saved.id, category.id)) ? { id: saved.id, categories: known, note: "" } : { ...failed, categories: known };
  } catch { return failed; }
}
