import { supabase } from "./supabaseClient";

type Found = { data: unknown; error: unknown };
type Reader = {
  auth: { getSession(): Promise<{ data: { session: { user: { id: string } } | null } }> };
  from(table: string): { select(columns: string): { eq(column: string, value: string): { maybeSingle(): PromiseLike<Found> } } };
};

const KEY = "terium-not-owner"; // this tab already knows that this login is a client's, so it does not ask again on every page
const known = (userId: string): boolean => { try { return window.sessionStorage.getItem(KEY) === userId; } catch { return false; } };
const remember = (userId: string): void => { try { window.sessionStorage.setItem(KEY, userId); } catch { /* it just asks again */ } };

// True only when the owner's login, which has no client account of its own, opens a client page. In every doubtful case the page opens as usual.
export async function ownerWithoutClient(db: Reader | null = supabase as unknown as Reader | null): Promise<boolean> {
  if (!db) return false;
  try {
    const userId = (await db.auth.getSession()).data.session?.user.id;
    if (!userId || known(userId)) return false;
    const owner = await db.from("owner_users").select("id").eq("auth_user_id", userId).maybeSingle();
    if (owner.error) return false;
    if (!owner.data) { remember(userId); return false; }
    const client = await db.from("clients").select("id").eq("auth_user_id", userId).maybeSingle();
    return !client.error && !client.data;
  } catch { return false; }
}
