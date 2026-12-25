import {
  Activity, CircleUserRound, Bot, BarChart3, CalendarClock, Users, Bell, Boxes, Building2, CircleHelp, ClipboardCheck, ClipboardList, CreditCard, Eye, FileClock, FileText, Filter, Folder, Gauge, Gift, Globe, History, Images,
  LayoutDashboard, Lock, MapPin, MessageSquareText, PackagePlus, Route, Search, Settings, ShieldCheck, ShoppingBag, Star, Store, Tags, Target,
} from "lucide-react";
import { useEffect, useState, type ComponentType } from "react";
import { quickLinksForPath, type QuickLinkIcon } from "../lib/quickLinks";
import { siteAssistantGateway } from "../lib/siteAssistantConfig";
import { screenAttentionGateway } from "../lib/screenAttentionMapConfig";
import { ownerBookingGateway } from "../lib/bookingConfig";
import { ownerMembershipGateway } from "../lib/membershipConfig";
import { showsProduct, unknownProducts, type MyProducts } from "../lib/myProducts";
import { readMyProducts } from "../lib/myProductsRead";


const icons: Record<QuickLinkIcon, ComponentType<{ size?: number; "aria-hidden"?: boolean; style?: React.CSSProperties }>> = {
  business: Building2, leads: Target, changes: MessageSquareText, analytics: BarChart3, reports: FileClock, funnel: Filter, seo: Search, locations: MapPin, health: Activity, domain: Globe,
  files: Folder, billing: CreditCard, journey: Route, history: History, notifications: Bell, privacy: Lock, shield: ShieldCheck, rewards: Gift, reviews: Star, settings: Settings,
  account: CircleUserRound, dashboard: LayoutDashboard, tutorial: CircleHelp, products: PackagePlus, photos: Images, store: Store, orders: ShoppingBag, setup: ClipboardList, inventory: Boxes, categories: Tags,
  catalog: Images, preview: Eye, content: FileText, requests: MessageSquareText, usage: Gauge, readiness: ClipboardCheck, assistant: Bot, attention: BarChart3, booking: CalendarClock, members: Users,
};

// Rendered once by App for the portal home and every Commerce page, below the page itself. It has its own wrapper (not `.nxq-page`, which is a full-screen-tall box) so it adds
// cards, not another empty screen.
export function QuickLinksFooter() {
  const path = window.location.pathname;
  const onPortalHome = path.replace(/\/+$/, "") === "/client";
  const [products, setProducts] = useState<MyProducts>(unknownProducts);
  useEffect(() => {
    if (!onPortalHome || (!ownerBookingGateway && !ownerMembershipGateway)) return;
    let live = true;
    void readMyProducts().then((next) => { if (live) setProducts(next); });
    return () => { live = false; };
  }, [onPortalHome]);
  const set = quickLinksForPath(path, { assistant: Boolean(siteAssistantGateway), attention: Boolean(screenAttentionGateway), booking: Boolean(ownerBookingGateway) && showsProduct(products, "booking"), members: Boolean(ownerMembershipGateway) && showsProduct(products, "membership") });
  if (!set) return null;
  const here = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return (
    <div className="quick-links-footer">
      <div className="portal-shell">
        <nav aria-labelledby={`quick-links-${set.id}`} className="panel panel-wide quick-links" data-testid={`quick-links-${set.id}`}>
          <h2 id={`quick-links-${set.id}`}>{set.title}</h2>
          <p className="subtle">{set.intro}</p>
          <div className="quick-links-grid">
            {set.links.map(({ href, label, hint, icon }) => {
              const Icon = icons[icon];
              return (
                <a aria-current={here === href ? "page" : undefined} className="icon-btn quick-link" href={href} key={href}>
                  <Icon aria-hidden size={20} style={{ flexShrink: 0 }} />
                  <span><strong>{label}</strong><small>{hint}</small></span>
                </a>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
