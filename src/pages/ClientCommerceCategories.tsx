import { useEffect, useState } from "react";
import { Save, Tags, Trash2 } from "lucide-react";
import { CommerceNav } from "../components/CommerceNav";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { isMainLogin, mayChange } from "../lib/staffAccess";
import { whyNot } from "../lib/whyNot";

type Category = {
  id: string;
  parent_category_id: string | null;
  name: string;
  description: string | null;
  sort_order: number;
  is_visible: boolean;
  product_count: number;
};

// True for the category itself and everything under it: those can't be its parent, or the two would sit inside each other.
function isUnder(id: string, ancestor: string, categories: { id: string; parent_category_id: string | null }[]): boolean {
  for (let current: string | null = id, step = 0; current && step < 50; step += 1) {
    if (current === ancestor) return true;
    current = categories.find((item) => item.id === current)?.parent_category_id ?? null;
  }
  return false;
}
const emptyDraft = { id: "", parent_category_id: "", name: "", description: "", sort_order: 0, is_visible: true };

export function ClientCommerceCategories() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [draft, setDraft] = useState(emptyDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => { void loadCategories(); }, []);

  async function loadCategories() {
    setLoading(true);
    setError("");
    if (!isSupabaseConfigured || !supabase) {
      setError("Commerce categories are temporarily unavailable. No category changes were made.");
      setLoading(false);
      return;
    }
    const session = await supabase.auth.getSession();
    if (!session.data.session) { window.location.replace("/portal/login"); return; }
    const result = await supabase.rpc("get_my_commerce_categories");
    if (result.error) setError("Categories could not be loaded right now. Please try again shortly.");
    else setCategories((result.data as Category[]) || []);
    setLoading(false);
  }

  async function saveCategory() {
    if (!supabase || !draft.name.trim()) { setError("Enter a category name before saving."); return; }
    setSaving(true); setError(""); setMessage("");
    const result = await supabase.rpc("save_my_commerce_category", {
      category_payload: {
        id: draft.id || null,
        parent_category_id: draft.parent_category_id || null,
        name: draft.name.trim(),
        description: draft.description.trim() || null,
        sort_order: draft.sort_order,
        is_visible: draft.is_visible,
      },
    });
    setSaving(false);
    if (result.error) { setError(whyNot(result.error, "Category could not be saved. Your previous category settings were left unchanged.")); return; }
    setMessage("Category saved."); setDraft(emptyDraft); await loadCategories();
  }

  async function deleteCategory(category: Category) {
    if (!supabase || !window.confirm(`Delete ${category.name}?`)) return;
    setError(""); setMessage("");
    const result = await supabase.rpc("delete_my_commerce_category", { category_uuid: category.id });
    if (result.error) setError("Category could not be deleted. No category changes were made.");
    else { setMessage(whyNot(result.error, "Category deleted.")); await loadCategories(); }
  }

  return (
    <main className="nxq-page"><section className="portal-shell">
      <CommerceNav />
      <div className="panel-title"><Tags size={22} /><div><h1>Commerce categories</h1><p className="subtle">Organize products into clear categories and subcategories.</p></div></div>
      {error ? <div className="auth-error">{error}</div> : null}
      {message ? <div className="auth-success">{message}</div> : null}
      {mayChange("products") ? <section className="panel panel-wide">
        <div className="panel-title"><Save size={20} /><h2>{draft.id ? "Edit category" : "Add category"}</h2></div>
        <div className="setup-form-grid">
          <label><span>Category name</span><input className="auth-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label><span>Parent category</span><select className="auth-input" value={draft.parent_category_id} onChange={(e) => setDraft({ ...draft, parent_category_id: e.target.value })}><option value="">No parent</option>{categories.filter((c) => !isUnder(c.id, draft.id, categories)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label><span>Sort order</span><input className="auth-input" type="number" value={draft.sort_order} onChange={(e) => setDraft({ ...draft, sort_order: Number(e.target.value) || 0 })} /></label>
          <label className="settings-card"><span>Visible in storefront</span><input type="checkbox" checked={draft.is_visible} onChange={(e) => setDraft({ ...draft, is_visible: e.target.checked })} /></label>
        </div>
        <label className="auth-label"><span>Description</span><textarea className="auth-input" rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
        <button className="wide-btn" disabled={saving} onClick={saveCategory} type="button">{saving ? "Saving..." : "Save category"}</button>
      </section> : null}
      <section className="panel panel-wide"><h2>Categories</h2>{loading ? <div className="empty-state">Loading categories...</div> : categories.length === 0 ? <div className="empty-state">No categories yet. They are optional: a category groups products, like Candles or Wax melts.</div> : categories.map((category) => (
        <article className="settings-card" key={category.id}><div className="panel-title panel-title-row"><div><strong>{category.name}</strong><p>{category.parent_category_id ? `Inside ${categories.find((c) => c.id === category.parent_category_id)?.name ?? "another category"} · ` : ""}{category.product_count} product{category.product_count === 1 ? "" : "s"} · {category.is_visible ? "visible" : "hidden"}</p></div><div style={{ display: "flex", gap: ".5rem" }}>{mayChange("products") ? <button className="icon-btn" type="button" onClick={() => setDraft({ id: category.id, parent_category_id: category.parent_category_id || "", name: category.name, description: category.description || "", sort_order: category.sort_order, is_visible: category.is_visible })}>Edit</button> : null}{isMainLogin() ? <button className="icon-btn" type="button" onClick={() => deleteCategory(category)}><Trash2 size={15} /> Delete</button> : null}</div></div></article>
      ))}</section>
    </section></main>
  );
}
