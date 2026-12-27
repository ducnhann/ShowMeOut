import type { Access } from './operators.ts';

// Who may call which admin route. Three kinds of signed-in people reach /admin:
// - shop: an operator of one registered shop (Become a seller). They work on their own shop only: its orders and sales, its store
//   policies, its staff, and (later) its own catalog. Every shared setting of the platform is closed to them.
// - staff: the deployment's own retailer staff (configured subjects, or operators approved before shops existed).
// - super: the ShowMeOut super admin. They run the platform and read the retailer's state, but never change a retailer's settings,
//   except the AI channels: whether Claude (MCP) and the web agent (UCP) may reach the catalog is switched from Platform › AI channels.
// Deny by default: a route missing from this table is closed to everyone, and a test fails when a registered route is missing.
type Kind = 'shop' | 'staff' | 'super';
const ALL: Kind[] = ['shop', 'staff', 'super'];
const RETAILER: Kind[] = ['staff'];
const RETAILER_READ: Kind[] = ['staff', 'super'];
const PLATFORM: Kind[] = ['super'];
export const ADMIN_ROUTES: Record<string, Kind[]> = {
  'GET /admin/ingestion-keys':['shop'], 'POST /admin/ingestion-keys':['shop'], 'DELETE /admin/ingestion-keys':['shop'],
  'POST /admin/ingestion-keys/:id/revoke':['shop'],
  'GET /admin/ingest-snapshots':['shop'], 'POST /admin/ingest-snapshots/:id/approve':['shop'],
  'POST /admin/ingest-snapshots/:id/retry':['shop'], 'POST /admin/ingest-snapshots/:id/skip':['shop'],
  'POST /admin/platform/shops/:shop/ingest-snapshots/:id/verify':PLATFORM,
  // A shop's own adapter, and replacing its source in use after an exact comparison.
  'GET /admin/catalog-source':['shop'], 'PUT /admin/catalog-source':['shop'],
  'POST /admin/catalog-source/test':['shop'], 'POST /admin/catalog-source/verify':['shop'],
  'POST /admin/catalog-source/compare':['shop'], 'GET /admin/catalog-source/removals':['shop'],
  'POST /admin/catalog-source/confirm':['shop'], 'POST /admin/catalog-source/cancel':['shop'], 'POST /admin/ingest-snapshots/:id/verify':['shop'],
  'GET /admin/catalog-feed':['shop'], 'PUT /admin/catalog-feed':['shop'], 'POST /admin/catalog-feed/check':['shop'],
  'GET /admin/onboarding-requests':['shop'], 'POST /admin/onboarding-requests':['shop'],
  'GET /admin/platform/onboarding-requests':PLATFORM, 'PUT /admin/platform/onboarding-requests':PLATFORM,
  'GET /admin/catalog-file':['shop'], 'POST /admin/catalog-file':['shop'], 'PUT /admin/catalog-file/:id/columns':['shop'],
  'GET /admin/catalog-file/:id/preview':['shop'], 'GET /admin/catalog-file/:id/rows':['shop'],
  'POST /admin/catalog-file/:id/approve-mapping':['shop'], 'POST /admin/catalog-file/:id/confirm':['shop'],
  'GET /admin/readiness':['shop'], 'GET /admin/readiness/issues':['shop'], 'GET /admin/readiness/issues.csv':['shop'], 'POST /admin/agent-preview':['shop'], 'POST /admin/shop-visibility': ['shop'], 'POST /admin/shop-orders': ['shop'], 'POST /admin/shop-terms':['shop'],
  'GET /admin/platform/readiness':PLATFORM, 'GET /admin/platform/review':PLATFORM, 'POST /admin/platform/review':PLATFORM,
  'GET /admin/source-health': ['shop'], 'GET /admin/platform/shops/:shop/source-health': PLATFORM,
  'GET /admin/sync-runs':['shop'], 'GET /admin/sync-runs/:id/quarantine':['shop'], 'GET /admin/sync-runs/:id/quarantine.csv':['shop'],
  'GET /admin/platform/sync-health':PLATFORM,
  'POST /admin/source/verify': ['shop'],
  'GET /admin/access': ALL, 'POST /admin/access/request': ALL,
  // Staff: a shop's owner sees and decides their own shop's staff; the super admin everyone's.
  'GET /admin/operators': ['shop', 'super'], 'GET /admin/operators/history': ['shop', 'super'], 'PUT /admin/operators': ['shop', 'super'],
  // Scoped to the shop for a shop operator (orders, sales and store policies of that shop only; an empty catalog until P3).
  'GET /admin/orders': ['shop', 'staff'], 'GET /admin/sales': ['shop', 'staff'], 'GET /admin/store-policies': ['shop', 'staff'], 'PUT /admin/store-policies': ['shop', 'staff'],
  // Orders paid on delivery: a shop's own, and the staff's all. The super admin runs the platform and handles no order; what reaches
  // them about one is a complaint.
  'GET /admin/cod-orders': ['shop', 'staff'], 'GET /admin/cod-orders/:id': ['shop', 'staff'], 'POST /admin/cod-orders/:id': ['shop', 'staff'],
  // Complaints: the super admin's list and decisions. A shop answers its own, and sees the photos of its own.
  'GET /admin/complaints': PLATFORM, 'GET /admin/complaints/:id': PLATFORM, 'POST /admin/complaints/:id': ALL, 'GET /admin/case-photos/:id': ALL,
  'GET /admin/notices': ALL, 'POST /admin/notices/read': ALL,
  // How a shop sells: its settings for orders paid on delivery, or its own website.
  'GET /admin/shop-checkout': ['shop'], 'GET /admin/shop-logo': ['shop'], 'POST /admin/shop-checkout': ['shop'],
  'GET /admin/shop-website': ['shop'], 'POST /admin/shop-website/verify': ['shop'], 'POST /admin/shop-website/try': ['shop'],
  'GET /admin/source': ALL, 'GET /admin/imports': ALL, 'GET /admin/mappings': ALL,
  // Catalog connection: each source's own (a shop its own source, mappings and imports; the retailer's staff the shared feed).
  'POST /admin/source/preview': ['shop', 'staff'], 'POST /admin/mappings/preview': ['shop', 'staff'], 'POST /admin/mappings': ['shop', 'staff'], 'POST /admin/imports': ['shop', 'staff'],
  'GET /admin/mappings/:id': ALL, 'GET /admin/imports/:id': ALL,
  // Settings shared by every shop of this retailer.
  'GET /admin/channels': RETAILER_READ, 'GET /admin/channels/history': RETAILER_READ, 'PUT /admin/channels': ['staff', 'super'],
  'GET /admin/checkout-policy': RETAILER_READ, 'PUT /admin/checkout-policy': RETAILER,
  'GET /admin/commerce-controls': RETAILER_READ, 'PUT /admin/commerce-controls': RETAILER,
  'GET /admin/capabilities': RETAILER_READ, 'GET /admin/shopping-status': RETAILER_READ, 'GET /admin/operations-summary': RETAILER_READ,
  'GET /admin/platform/shops/:shop/catalog-source': PLATFORM, 'PUT /admin/platform/shops/:shop/catalog-source': PLATFORM,
  'POST /admin/platform/shops/:shop/catalog-source/confirm': PLATFORM,
  'POST /admin/platform/shops/:shop/catalog-source/test': PLATFORM, 'POST /admin/platform/shops/:shop/catalog-source/verify': PLATFORM,
  // The platform's own pages.
  'GET /admin/platform/sellers': PLATFORM, 'PUT /admin/platform/sellers': PLATFORM, 'GET /admin/platform/products': PLATFORM,
  'PUT /admin/platform/products': PLATFORM, 'GET /admin/platform/quality': PLATFORM, 'GET /admin/platform/audit': PLATFORM,
  'GET /admin/platform/shops': PLATFORM, 'PUT /admin/platform/shops': PLATFORM,
};
export const kindOf = (standing: Access | undefined): Kind | undefined =>
  !standing || standing.state !== 'approved' ? undefined : standing.role === 'super_admin' ? 'super' : standing.sellerId ? 'shop' : 'staff';
// true when this person may call the route. A person not yet approved only reaches the routes the hook already lets through.
export function admitted(method: string, route: string | undefined, standing: Access | undefined) {
  const kinds = route ? ADMIN_ROUTES[method + ' ' + route] : undefined;
  if (!kinds) return false;
  const kind = kindOf(standing);
  return kind ? kinds.includes(kind) : kinds === ALL;
}
