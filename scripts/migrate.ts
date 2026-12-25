import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { database } from '../apps/api/db.ts';

// Role passwords become part of SQL text, so only plain characters are accepted.
export function rolePassword(value:string,name:string){
  if(!/^[A-Za-z0-9_-]{24,128}$/.test(value))throw new Error(name+' needs 24 to 128 letters, digits, "-" or "_"');
  return value;
}
// Without passwords the roles get the fixed local ones. A deployment passes its own, and changing them there takes effect here.
export async function migrate(adminUrl: string, passwords: {app?:string;retailer?:string} = {}) {
  const own={showmeout_app:passwords.app&&rolePassword(passwords.app,'APP_DB_PASSWORD'),retailer_app:passwords.retailer&&rolePassword(passwords.retailer,'RETAILER_DB_PASSWORD')};
  const admin = database(adminUrl);
  try {
    for (const [role, password, dbName] of [
      ['showmeout_app', 'local-app-only', 'showmeout'], ['retailer_app', 'local-retailer-only', 'showmeout_retailer'],
    ] as const) {
      if (!(await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role])).rowCount) {
        await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${own[role]||password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
      } else if (own[role]) await admin.query(`ALTER ROLE ${role} PASSWORD '${own[role]}'`);
      if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [dbName])).rowCount) await admin.query(`CREATE DATABASE ${dbName}`);
    }
  } finally { await admin.end(); }
  for (const [dbName, files] of [['showmeout', ['001-catalog.sql','002-catalog-commerce.sql','003-ucp-requests.sql','004-commerce-controls.sql','005-guest-shopping.sql','006-ucp-revisions.sql','007-retailer-settings.sql','008-guest-idle.sql','009-order-reporting.sql','010-billing.sql','011-drop-billing.sql','012-operators.sql','013-platform-admin.sql','014-shop-registration.sql','015-shops.sql','016-shop-catalogs.sql','017-catalog-sources.sql','017b-catalog-observations.sql','017c-catalog-freshness.sql','017d-catalog-clock-skew.sql','018-ingestion.sql','018b-file-uploads.sql','019-onboarding-requests.sql','020-sync-runs.sql','021-shop-profile.sql','022-shop-visibility.sql','023-order-mode.sql','024-order-stage.sql','025-hosted-checkout.sql']], ['showmeout_retailer', ['001-retailer.sql','002-retailer-hosted.sql','003-retailer-guests.sql','004-retailer-promotions.sql','005-retailer-checkout-policy.sql','006-retailer-sellers.sql','007-retailer-store-policies.sql','008-retailer-store-policies-english.sql','009-seller-store-policies.sql','010-retailer-cod-orders.sql','011-hosted-checkout.sql']]] as const) {
    const url = new URL(adminUrl); url.pathname = `/${dbName}`;
    const pool = database(url.href);
    try {
      await pool.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
      // 015 reinstates pre-016 audit constraints. Don't replay older DDL over a completed 016 schema.
      const upgraded = dbName === 'showmeout' && (await pool.query("SELECT to_regclass('public.shop_catalogs') IS NOT NULL AS ready")).rows[0].ready;
      for (const file of files) if (!upgraded || file >= '017') await pool.query(await readFile(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
    } finally { await pool.end(); }
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const url = process.env.ADMIN_DATABASE_URL;
  if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Local ADMIN_DATABASE_URL required; production provisioning is separate');
  await migrate(url, {app:process.env.APP_DB_PASSWORD,retailer:process.env.RETAILER_DB_PASSWORD});
  console.log('Local middleware and retailer migrations applied');
}

