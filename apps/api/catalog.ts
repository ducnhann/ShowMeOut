import {lockedCatalog,validateApproval,checkActor,type Approval} from './source-approval.ts';
import {isDemoStore} from '../../packages/contracts/demo-stores.ts';
import {lockShop,sourceAudit} from './catalog-sources.ts';
import {stagedActivation,finishStage} from '../worker/staged.ts';
import {logRun,type RowError} from './sync-runs.ts';
import {catalogTTL,observationSchema,observationTime} from '../../packages/contracts/catalog.ts';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {freshRating} from '../../packages/contracts/catalog.ts';
import { MappingSchema, mapItem, sourceIdentity, searchableText, defaultMapping, type Mapping, type Scope, type CatalogItem } from '../../packages/contracts/catalog.ts';
import { mergeBounds, parseCatalogQuery, wordStartRegex } from '../../packages/contracts/search.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { requireChannel, type Channel } from './retailer-settings.ts';
import { scoped } from './db.ts';
import { NOT_TAKEN_DOWN, VISIBLE_OFFER } from './platform-admin.ts';
import { shopPage } from '../../packages/contracts/readiness.ts';
import { systemCategories, systemTaxonomy, type SystemCategory } from '../../packages/contracts/system-taxonomy.ts';

// shop: a registered shop's own mapping, for its own source; undefined: the shared feed's mapping.
export async function approveMapping(pool: Pool, scope: Scope, input: unknown, approver: string, shop?: string, sourceId?: string, sourceVersion?: number) {
  const mapping = MappingSchema.parse(input);
  if (!approver.trim() || approver.length > 200) throw new AppError('invalid_approver');
  return scoped(pool, scope, async db => {
    await db.query('INSERT INTO tenants VALUES ($1,$2) ON CONFLICT DO NOTHING', [scope.tenant, scope.environment]);
    await db.query('INSERT INTO catalogs(tenant_id,environment) VALUES ($1,$2) ON CONFLICT DO NOTHING', [scope.tenant, scope.environment]);
    if (shop) {
      await lockShop(db,scope,shop);
      await db.query('INSERT INTO shop_catalogs(tenant_id,environment,seller_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [scope.tenant, scope.environment, shop]);
    }
    if (sourceId) {
      const source=(await db.query('SELECT state,config_version FROM catalog_sources WHERE id=$1 AND seller_id=$2 FOR UPDATE',[sourceId,shop])).rows[0];
      if(!source)throw new AppError('source_not_found',404);
      if(!['draft','active'].includes(source.state)||sourceVersion!==undefined && sourceVersion!==source.config_version)
        throw new AppError('source_superseded',409);
    }
    // Deployment-provided fixtures have no registry credentials.
    if (shop && !sourceId) {
      const bound = (await db.query("SELECT id, created_by,state FROM catalog_sources WHERE seller_id=$1 AND authoritative",[shop])).rows[0];
      if (bound && (bound.created_by !== 'static-fixture' || bound.state !== 'active')) throw new AppError('source_not_configured',409);
      sourceId = bound?.id ?? (await db.query(`INSERT INTO catalog_sources(tenant_id,environment,seller_id,kind,state,authoritative,created_by)
        VALUES($1,$2,$3,'retailer_rest','active',true,'static-fixture') RETURNING id`,[scope.tenant,scope.environment,shop])).rows[0].id;
    }
    const result = await db.query('INSERT INTO mappings(tenant_id,environment,definition,approved_by,seller_id,source_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [scope.tenant, scope.environment, mapping, approver, shop ?? null, sourceId ?? null]);
    return result.rows[0].id as string;
  });
}

export async function currentGeneration(pool: Pool, scope: Scope, shop?: string) {
  return scoped(pool, scope, async db => (shop ? await db.query('SELECT generation FROM shop_catalogs WHERE seller_id=$1', [shop]) : await db.query('SELECT generation FROM catalogs')).rows[0]?.generation as number | undefined);
}
// A registered shop's offers live beside the shared feed's in one table. Their source ids carry the shop so the two never meet, and
// their product and variant ids carry it too ("<id>@<shop>"): two shops may both call a product "p1", and the commerce engine reads
// the shop from the variant id to price the line from that shop's own database.
export const shopSourcePrefix = (shop: string) => `shop:${shop}:`;
export const shopOfferId = (id: string, shop: string) => `${id}@${shop}`;

export function preview(items: unknown[], mapping: Mapping = defaultMapping) {
  mapping = MappingSchema.parse(mapping);
  return items.map(input => {
    try { return { item: mapItem(input,mapping), issue: null }; }
    catch { return { item: null, issue: 'invalid_source_item' }; }
  });
}

async function identity(db: PoolClient, scope: Scope, kind: string, sourceId: string): Promise<string> {
  const result = await db.query(`INSERT INTO identities(tenant_id,environment,kind,source_id) VALUES ($1,$2,$3,$4)
    ON CONFLICT(tenant_id,environment,kind,source_id) DO UPDATE SET source_id=excluded.source_id RETURNING canonical_id`,
  [scope.tenant, scope.environment, kind, sourceId]);
  return result.rows[0].canonical_id;
}

// What a feed's last accepted fetch said: validators for the next request, and the contents and time it stood for.
// reading: the settings the file was read with. Other settings may make something else of the same file.
export type FeedState={etag?:string;lastModified?:string;rows:string;observedAt:string|null;reading:string};
export type CompleteSnapshot = {family:'live'|'manual';feed?:FeedState;observedAt?:string;reportedAt?:string;receivedAt?:string} & ({
  source?: 'retailer-rest-v1'; mode?: 'full_snapshot'; revision: number; items: unknown[]; complete: true; total: number;
} | {
  source?: 'retailer-rest-v1'; mode: 'delta'; revision: number; items: unknown[]; tombstones: string[]; complete: true; total: number;
});
// shop: import a registered shop's own catalog. Its offers are named for the shop whatever the feed says (a shop cannot publish as
// another shop), it replaces only that shop's offers, and a product the platform has not seen waits for the super admin's review.
export async function activate(pool: Pool, scope: Scope, mappingId: string, expectedGeneration: number,
  snapshot: CompleteSnapshot, lease?: { jobId: string; token: string; startedAt?: Date; total?: number; rowErrors?: RowError[] }, shop?: { id: string; name: string }) {
  if (snapshot.source !== undefined && snapshot.source !== 'retailer-rest-v1') throw new AppError('non_authoritative_source', 409);
  if (snapshot.complete !== true || snapshot.items.length !== snapshot.total || snapshot.total > 10000 || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) throw new AppError('incomplete_snapshot');
  const mode = snapshot.mode ?? 'full_snapshot';
  const rawTombstones = snapshot.mode === 'delta' ? snapshot.tombstones.map(id => id.trim()) : [];
  if (rawTombstones.some(id => !id || id.length > 120) || new Set(rawTombstones).size !== rawTombstones.length) throw new AppError('invalid_tombstone');
  const prefix = shop ? shopSourcePrefix(shop.id) : '';
  const tombstones = rawTombstones.map(id => prefix + id);
  return scoped(pool, scope, async db => {
    const mapping = (await db.query('SELECT definition,seller_id,source_id FROM mappings WHERE id=$1', [mappingId])).rows[0];
    if (!mapping || (mapping.seller_id ?? undefined) !== shop?.id) throw new AppError('mapping_not_approved', 409);
    const locked=shop?await lockedCatalog(db,scope,shop.id,mapping.source_id,true):undefined;
    const approved = MappingSchema.parse(mapping.definition);
    const seen = new Set<string>(tombstones);
    const rows = snapshot.items.map(input => {
      let sourceId: string;
      try { sourceId = prefix + sourceIdentity(input,approved); } catch { throw new AppError('unidentifiable_record'); }
      if (seen.has(sourceId)) throw new AppError('duplicate_variant');
      seen.add(sourceId);
      let item: CatalogItem | null;
      try { item = mapItem(input,approved); } catch { item = null; }
      if (item && locked) item = { ...item, productId: scope.environment==='demo' && isDemoStore(locked.shop.id) ? item.productId : shopOfferId(item.productId, locked.shop.id), variantId: shopOfferId(item.variantId, locked.shop.id), seller: locked.shop };
      if (item && item.sourceRevision > snapshot.revision) throw new AppError('inconsistent_revision');
      return { sourceId, item };
    });
    const hash = createHash('sha256').update(JSON.stringify({ ...(approved.version === 2 ? {mapping:approved} : {}), mode, rows: [...rows].sort((a,b) => a.sourceId.localeCompare(b.sourceId)), tombstones: [...tombstones].sort() })).digest('hex');
    const catalog=locked?.catalog??(await db.query('SELECT * FROM catalogs FOR UPDATE')).rows[0];
    const source=locked?.source;
    let approval:Approval|undefined;
    let stagedId:string|undefined;
    if(shop && !lease)throw new AppError('job_lease_lost',409);
    if (lease) {
      const owned=(await db.query(`SELECT * FROM jobs WHERE id=$1 AND lease=$2 AND mapping_id=$3 AND state='running'
        AND lease_until>clock_timestamp() FOR UPDATE`,[lease.jobId,lease.token,mappingId])).rows[0];
      if(!owned)throw new AppError('job_lease_lost',409);
      if(locked){
        if(owned.source_id!==source.id||owned.source_config_version!==source.config_version)throw new AppError('source_superseded',409);
        if(owned.snapshot_ref&&await stagedActivation(db,owned.id,snapshot.revision))stagedId=owned.snapshot_ref;
        approval=owned.approval;
        if(approval){
          if(approval.mappingId!==mappingId||approval.id!==owned.snapshot_ref||approval.generation!==owned.reviewed_generation||
            JSON.stringify(approval.snapshot)!==JSON.stringify(snapshot))throw new AppError('preview_outdated',409);
          validateApproval(scope,locked,approval);
          await checkActor(db,shop!.id,approval);
          if(mode==='full_snapshot'){
            const removed=await db.query(`SELECT source_id FROM variants WHERE starts_with(source_id,$1)
              AND tombstone_revision IS NULL AND NOT(source_id=ANY($2::text[]))`,[prefix,[...seen]]);
            const ids=removed.rows.map(r=>r.source_id.slice(prefix.length)).sort();
            if(JSON.stringify(ids)!==JSON.stringify(approval.removals))throw new AppError('preview_outdated',409);
          }
          if(approval.mode==='switch' && rows.some(r=>!r.item)){
            const bad=rows.filter(r=>!r.item).map(r=>r.sourceId);
            if((await db.query('SELECT FROM variants WHERE source_id=ANY($1) AND tombstone_revision IS NULL',[bad])).rowCount)
              throw new AppError('invalid_replacement',409);
          }
        }else if(source.state!=='active'||!source.authoritative||owned.snapshot_ref&&(!stagedId||source.kind!=='push_api'))throw new AppError('source_superseded',409);
      }
    }
    if (!catalog || catalog.generation !== expectedGeneration) throw new AppError('activation_conflict',409);
    const last=source?source.last_revision:catalog.source_revision;
    if (last!=null && (BigInt(snapshot.revision)<BigInt(last) ||
      ['file_upload','push_api'].includes(source?.kind) && BigInt(snapshot.revision)===BigInt(last)))throw new AppError('older_snapshot',409);
    if (String(snapshot.revision)===last && (source?source.last_hash:catalog.source_hash)!==hash)throw new AppError('same_revision_conflict',409);
    const file=['file_upload','file_feed'].includes(source?.kind);
    const family=file||source?.kind==='push_api'?'manual':'live';
    const now=Date.now();
    let observed:Date|null=null,reported:Date|null=null;
    let received:number;
    try {
      received=snapshot.receivedAt===undefined && family==='live'?now:Date.parse(observationSchema.parse(snapshot.receivedAt));
      // The receipt is the database's clock. Allow it the same two minutes as a source's.
      if(snapshot.family!==family||!Number.isFinite(received)||received>now+120000)throw new Error();
      if(snapshot.observedAt!==undefined){
        const raw=snapshot.reportedAt??snapshot.observedAt;
        observed=observationTime(raw,received);
        reported=new Date(raw);
        if(snapshot.reportedAt!==undefined && (family!=='live'||observed.getTime()!==Date.parse(snapshot.observedAt)))throw new Error();
      }
      else if(!file)throw new Error();
      if(source?.kind==='file_upload' && observed && Date.parse(snapshot.observedAt!)>received)throw new Error();
    } catch {throw new AppError('invalid_observation',409)}
    if(observed && reported){
      // The same producer time always uses the original cap, including after the wall clock catches up.
      for(const history of [source,catalog]){
        const effective:Date|null|undefined=history?.last_observed_at;
        const previous:Date|null|undefined=history?.last_reported_at??effective;
        if(!previous)continue;
        if(reported<previous || (source?.kind==='file_upload' && reported<=previous))throw new AppError('older_observation',409);
        if(effective && reported.getTime()===previous.getTime() && effective<observed)observed=effective;
      }
      if(observed<catalog.last_observed_at||observed<source?.last_observed_at)throw new AppError('older_observation',409);
    }
    let undatedHash:string|undefined;
    if(!observed){
      // Internal revisions order files. They do not prove a newer observation.
      const contents=rows.map(({sourceId,item})=>({sourceId,item:item && {...item,sourceRevision:undefined,seller:undefined}}))
        .sort((a,b)=>a.sourceId<b.sourceId?-1:a.sourceId>b.sourceId?1:0);
      undatedHash=createHash('sha256').update(JSON.stringify({mode,contents,tombstones:[...tombstones].sort()})).digest('hex');
      // A new source or mapping cannot give the same shop a new first receipt.
      const replay=await db.query('SELECT FROM imports WHERE seller_id=$1 AND undated_hash=$2 LIMIT 1',[shop!.id,undatedHash]);
      if(replay.rowCount)throw new AppError('undated_replay',409);
    }
    // A system that pushes confirms its prices as often as it likes. A file is a price list, which its shop replaces when it changes.
    const ttl=catalogTTL[!file&&source?.kind==='push_api'?'push':family];
    const commercialExpiry=new Date(observed?observed.getTime()+ttl.commercial*1000:0);
    const descriptionExpiry=new Date((observed?.getTime()??received)+(source?.config.descriptiveDays*86400||ttl.descriptive)*1000);
    const generation = expectedGeneration + 1;
    const accepted = rows.filter(row => row.item).length;
    const job = await db.query(`INSERT INTO imports(tenant_id,environment,mapping_id,generation,source_revision,received,accepted,quarantined,seller_id,undated_hash)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [scope.tenant, scope.environment, mappingId, generation, snapshot.revision, rows.length, accepted, rows.length-accepted, shop?.id ?? null,undatedHash]);
    const importId: string = job.rows[0].id;
    for (const row of rows) {
      if (!row.item) {
        await db.query('INSERT INTO quarantine VALUES ($1,$2,$3,$4,$5)', [scope.tenant, scope.environment, importId, row.sourceId, 'invalid_source_item']);
        continue;
      }
      let item = row.item;
      const previous=(await db.query('SELECT item,tombstone_revision,observed_at,commercial_expires_at,commercial_source_id FROM variants WHERE source_id=$1',[row.sourceId])).rows[0];
      if(previous?.tombstone_revision!=null)throw new AppError('tombstoned_identifier',409);
      if(previous && item.productId!==previous.item.productId)throw new AppError('variant_parent_changed',409);
      if(observed && observed<previous?.observed_at)throw new AppError('older_observation',409);
      const baseline=source?(await db.query('SELECT item FROM catalog_row_revisions WHERE source_id=$1 AND variant_key=$2',[source.id,row.sourceId])).rows[0]:previous;
      if(baseline && item.sourceRevision<baseline.item.sourceRevision)throw new AppError('older_item_revision',409);
      if(baseline && item.sourceRevision===baseline.item.sourceRevision &&
        !(await db.query('SELECT $1::jsonb=$2::jsonb AS same',[baseline.item,item])).rows[0].same)throw new AppError('same_item_revision_conflict',409);
      if(source)await db.query(`INSERT INTO catalog_row_revisions VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT(tenant_id,environment,source_id,variant_key) DO UPDATE SET revision=excluded.revision,item=excluded.item`,
        [scope.tenant,scope.environment,source.id,row.sourceId,item.sourceRevision,item]);
      if(!observed && previous) item={...item,priceMinor:previous.item.priceMinor,availability:previous.item.availability,delivery:previous.item.delivery};
      const productId = await identity(db, scope, 'product', item.productId);
      const variantId = await identity(db, scope, 'variant', item.variantId);
      await db.query(`INSERT INTO variants(tenant_id,environment,source_id,canonical_id,product_id,mapping_id,item,search_text,observed_at,commercial_expires_at,descriptive_expires_at,generation,catalog_source_id,commercial_source_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        ON CONFLICT(tenant_id,environment,source_id) DO UPDATE SET item=excluded.item,search_text=excluded.search_text,mapping_id=excluded.mapping_id,
          observed_at=excluded.observed_at,commercial_expires_at=excluded.commercial_expires_at,descriptive_expires_at=excluded.descriptive_expires_at,
          generation=excluded.generation,catalog_source_id=excluded.catalog_source_id,commercial_source_id=excluded.commercial_source_id`,
      [scope.tenant,scope.environment,row.sourceId,variantId,productId,mappingId,item,searchableText(item),
        observed??previous?.observed_at??null,!observed&&previous?previous.commercial_expires_at:commercialExpiry,descriptionExpiry,
        generation,source?.id,observed?source?.id:previous?.commercial_source_id]);
      if (shop) await db.query(`INSERT INTO product_moderation(tenant_id,environment,product_id,state,reason) VALUES($1,$2,$3,'pending_review',$4)
        ON CONFLICT(tenant_id,environment,product_id) DO NOTHING`, [scope.tenant, scope.environment, item.productId, 'New product from ' + shop.name + ': waiting for review']);
    }
    for (const sourceId of tombstones) {
      const previous = (await db.query('SELECT item,tombstone_revision FROM variants WHERE source_id=$1 FOR UPDATE', [sourceId])).rows[0];
      if (previous?.tombstone_revision === null && BigInt(snapshot.revision) <= BigInt(previous.item.sourceRevision)) throw new AppError('older_tombstone', 409);
      if (previous) await db.query('UPDATE variants SET tombstone_revision=$1,generation=$2 WHERE source_id=$3 AND tombstone_revision IS NULL', [snapshot.revision, generation, sourceId]);
    }
    if (mode === 'full_snapshot') {
      // Only this source's offers: a shop's import never touches the shared feed or another shop, and the shared feed never a shop.
      await db.query(`UPDATE variants SET tombstone_revision=$1,generation=$2 WHERE NOT(source_id=ANY($3::text[])) AND tombstone_revision IS NULL
        AND ${shop ? "starts_with(source_id,$4)" : "NOT starts_with(source_id,'shop:')"}`, [snapshot.revision, generation, [...seen], ...(shop ? [prefix] : [])]);
    }
    if(locked && shop){
      const count=await db.query('SELECT count(*) AS n FROM variants WHERE starts_with(source_id,$1) AND tombstone_revision IS NULL',[prefix]);
      if(Number(count.rows[0].n)>10000)throw new AppError('catalog_too_large',409);
      if(approval?.mode==='switch')await db.query(`UPDATE catalog_sources SET state='disabled',authoritative=false,config_version=config_version+1,
        next_run_at=NULL,updated_at=now() WHERE id=$1`,[locked.incumbent.id]);
      await db.query(`UPDATE catalog_sources SET state='active',authoritative=true,last_revision=$2,last_hash=$3,
        last_observed_at=coalesce($4,last_observed_at),last_run_at=clock_timestamp(),last_success_at=clock_timestamp(),last_error_code=NULL,
        last_reported_at=coalesce($5,last_reported_at),feed=coalesce($6::jsonb,feed),
        next_run_at=coalesce(next_run_at,now()+refresh_seconds*interval '1 second') WHERE id=$1`,[source.id,snapshot.revision,hash,observed,reported,snapshot.feed&&JSON.stringify(snapshot.feed)]);
      // An adapter or a feed that was set up but never used would otherwise stay in front of the source that now works.
      if(approval?.mode==='first'&&['push_api','file_upload','file_feed'].includes(source.kind)){
        const unused=(await db.query(`UPDATE catalog_sources SET state='disabled',config_version=config_version+1,updated_at=now()
          WHERE seller_id=$1 AND id<>$2 AND state='draft' AND kind IN ('retailer_rest','file_feed') RETURNING id`,[shop.id,source.id])).rows;
        for(const {id} of unused)await sourceAudit(db,scope,{id,sellerId:shop.id,state:'disabled'},approval.actor,'first_source_active');
      }
      if(approval)await db.query(`INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash)
        VALUES($1,$2,'source',$3,'active',$4,$5)`,[scope.tenant,scope.environment,shop.id+'/'+source.id,approval.mode,createHash('sha256').update(approval.actor).digest('hex')]);
    }
    if (shop) await db.query(`UPDATE shop_catalogs SET generation=$1,source_revision=$2,source_hash=$3,activated_at=now(),
      last_observed_at=coalesce($5,last_observed_at),last_reported_at=coalesce($6,last_reported_at) WHERE seller_id=$4`, [generation, snapshot.revision, hash, shop.id,observed,reported]);
    else await db.query('UPDATE catalogs SET generation=$1,source_revision=$2,source_hash=$3,activated_at=now(),last_observed_at=$4,last_reported_at=$5', [generation, snapshot.revision, hash,observed,reported]);
    if (lease) {
      const done=await db.query(`UPDATE jobs SET state='succeeded',lease_until=NULL,error_code=NULL
        WHERE id=$1 AND lease=$2 AND state='running' AND lease_until>clock_timestamp()`, [lease.jobId, lease.token]);
      if(!done.rowCount)throw new AppError('job_lease_lost',409);
      if(stagedId)await finishStage(db,stagedId,rows.length-accepted);
      // A file may have rows that could not even be named. They count as refused, and the file's own list says where they are.
      const uploaded=stagedId?(await db.query("SELECT total,preview->'rowErrors' AS errors FROM ingest_snapshots WHERE id=$1 AND origin<>'push_api'",[stagedId])).rows[0]:undefined;
      const total=lease.total??uploaded?.total??rows.length;
      await logRun(db,lease.jobId,{startedAt:lease.startedAt,outcome:accepted<total?'partial':'success',importId,total,accepted,
        quarantined:total-accepted,observedAt:observed,rowErrors:lease.rowErrors??uploaded?.errors});
    }
    return { importId, generation, accepted, quarantined: rows.length-accepted };
  });
}

// limit counts products, not rows: every matching offer (size, colour, seller) of the first `limit` products is returned, so a
// product card can offer all of its variants and sellers. Rows of one product stay together, in source order.
// A price condition in the query ("tee over 200k") or in `price` (VND) bounds the offers; only offers with a fresh price can satisfy it.
export async function searchCatalog(pool: Pool, scope: Scope, query: string, limit = 10, channel?: Channel, price: { min?: number; max?: number } = {},
  // System categories ("tops", "shoes") or specific types ("sandals"); any listed one matches, and an empty list means every category.
  categories: readonly string[] = [],
  // A shop trying out its own catalog also finds its products that still wait for review. Nobody else does.
  own?: string) {
  if (query.length > 200 || !Number.isInteger(limit) || limit < 1 || limit > 50) throw new AppError('invalid_search');
  if (categories.length > 10 || categories.some(value => typeof value !== 'string' || !value.trim() || value.length > 40)) throw new AppError('invalid_search');
  const wanted = categories.map(value => value.trim().toLowerCase());
  const parsed = parseCatalogQuery(query);
  const bounds = mergeBounds(parsed, price);
  const terms = parsed.terms.map(wordStartRegex);
  return scoped(pool, scope, async db => {
    if (channel) await requireChannel(db, channel);
    const result = await db.query(`WITH matched AS (SELECT canonical_id AS id, product_id, source_id, item, mapping_id, generation, observed_at,
        commercial_expires_at, commercial_expires_at>now() AS fresh
        FROM variants WHERE tombstone_revision IS NULL AND descriptive_expires_at>now() AND ${own === undefined ? VISIBLE_OFFER : `starts_with(source_id,$6) AND ${NOT_TAKEN_DOWN}`} AND (' ' || search_text || ' ') ~ ALL($1::text[])
          AND ($3::bigint IS NULL OR (commercial_expires_at>now() AND (item->>'priceMinor')::bigint >= $3))
          AND ($4::bigint IS NULL OR (commercial_expires_at>now() AND (item->>'priceMinor')::bigint <= $4))
          AND ($5::text[] IS NULL OR lower(item->>'category')=ANY($5) OR lower(item->'attributes'->>'type')=ANY($5))),
      products AS (SELECT product_id, min(source_id) AS first FROM matched GROUP BY product_id ORDER BY first LIMIT $2)
      SELECT matched.* FROM matched JOIN products USING (product_id) ORDER BY products.first, matched.source_id LIMIT 600`,
    [terms, limit, bounds.min ?? null, bounds.max ?? null, wanted.length ? wanted : null, ...(own === undefined ? [] : [shopSourcePrefix(own)])]);
    const selling = await sellingFacts(db);
    return result.rows.map(row => publicItem(row, selling));
  });
}
// The shops whose buyers finish on the shop's own website, with that website (ADR 0013). Read apart from the offers: under row
// security a join compares every offer with every shop.
async function websiteShops(db: PoolClient) {
  return new Map((await db.query("SELECT seller_id,website,website_verified=website AS verified FROM shops WHERE order_mode='website'")).rows.map(row => [row.seller_id as string, { site: row.website as string, verified: row.verified === true }]));
}
type SellingFacts = { websites: Awaited<ReturnType<typeof websiteShops>>; closed: ReadonlySet<string>; dead: ReadonlySet<string> };
// closed: shops that sell through ShowMeOut but have not finished their settings. dead: product pages that did not open when the shop tried them.
async function sellingFacts(db: PoolClient): Promise<SellingFacts> {
  const websites = await websiteShops(db);
  return { websites, closed: new Set((await db.query("SELECT seller_id FROM shops WHERE order_mode='showmeout' AND NOT hosted_ready")).rows.map(row => row.seller_id as string)),
    dead: new Set(websites.size ? (await db.query('SELECT seller_id,url FROM shop_link_failures')).rows.map(row => row.seller_id + ' ' + row.url) : []) };
}
function publicItem(row: { item: CatalogItem; source_id: string; id: string; product_id: string; fresh: boolean; observed_at: Date|null; commercial_expires_at: Date; mapping_id: string; generation: number }, selling: SellingFacts) {
  const item = row.item as CatalogItem;
  const shop = row.source_id.startsWith('shop:') ? row.source_id.split(':')[1]! : undefined, website = shop ? selling.websites.get(shop) : undefined;
  // Why this offer cannot be bought although it can be seen. Being shown does not depend on it.
  const saleBlocked = shop && selling.closed.has(shop) ? 'checkout_not_ready' as const : !website ? undefined : !website.verified ? 'website_unverified' as const :
    !shopPage(item.url, website.site) ? 'no_link' as const : selling.dead.has(shop + ' ' + item.url) ? 'link_failed' as const : undefined;
  const page = website && !saleBlocked ? shopPage(item.url, website.site) : undefined;
  return { id: row.id, productId: row.product_id, title: item.title, retailerVariantId: item.variantId,
    ...(item.rating?{rating:freshRating(item.rating)}:{}),
    priceMinor: row.fresh ? item.priceMinor : null, currency: item.currency, availability: row.fresh ? item.availability : 'unknown',
    snapshotFresh: row.fresh, observedAt: row.observed_at??undefined, commercialExpiresAt: row.commercial_expires_at,
    mappingId: row.mapping_id, generation: row.generation, retailerUrl: item.url, imageUrl: item.imageUrl,
    // Never sold through ShowMeOut's cart. shopPage is missing when saleBlocked says why.
    ...(website ? { buyAtShop: true, ...(page ? { shopPage: page } : {}) } : {}), ...(saleBlocked ? { saleBlocked } : {}),
    // Offer facts when the retailer supplies them. The delivery fee is commercial, so it is suppressed with the price when stale.
    ...(item.productTitle ? { productTitle: item.productTitle } : {}), ...(item.category ? { category: item.category } : {}), ...(item.attributes ? { attributes: item.attributes } : {}),
    ...(item.sourceCategory ? { sourceCategory: item.sourceCategory } : {}), ...(item.googleCategory ? { googleCategory: item.googleCategory } : {}),
    ...(item.options ? { options: item.options } : {}), ...(item.seller ? { seller: item.seller } : {}),
    ...(item.delivery ? { delivery: { ...item.delivery, feeMinor: row.fresh ? item.delivery.feeMinor : null } } : {}) };
}
export async function getCatalogItem(pool: Pool, scope: Scope, id: string, channel?: Channel) {
  return scoped(pool, scope, async db => {
    if (channel) await requireChannel(db, channel);
    const result = await db.query(`SELECT canonical_id AS id,product_id,source_id,item,mapping_id,generation,observed_at,commercial_expires_at,
      commercial_expires_at>now() AS fresh FROM variants WHERE canonical_id=$1 AND tombstone_revision IS NULL AND descriptive_expires_at>now() AND ${VISIBLE_OFFER}`, [id]);
    if (!result.rowCount) throw new AppError('not_found', 404);
    return publicItem(result.rows[0], await sellingFacts(db));
  });
}

// How the commerce engine prices a registered shop that keeps no database with it: from what the shop imported (ADR 0013). The shop is
// known even when the offer is not on sale, so a line already in a cart keeps its seller.
export const importedOffers = (pool: Pool, scope: Scope) => (shop: string, id: string) => scoped(pool, scope, async db => {
  const seller = (await db.query("SELECT name,order_mode FROM shops WHERE seller_id=$1 AND state='active'", [shop])).rows[0];
  if (!seller) return undefined;
  const row = (await db.query(`SELECT item,commercial_expires_at>now() AND descriptive_expires_at>now() AS fresh FROM variants
    WHERE source_id=$1 AND tombstone_revision IS NULL AND ${VISIBLE_OFFER}`, [shopSourcePrefix(shop) + id])).rows[0];
  if (!row) return { name: seller.name as string };
  const item = row.item as CatalogItem;
  return { name: seller.name as string, item: { ten: item.title, gia_ban: String(item.priceMinor), ton_kho: item.availability === 'in_stock' ? 'con_hang' as const : 'tam_het' as const,
    danh_muc: item.category, ...(item.imageUrl ? { anh: item.imageUrl } : {}), current: row.fresh as boolean && seller.order_mode === 'showmeout' } };
});

// What the cart view shows about a cart line besides the retailer's own fields: the canonical catalog id (replace_cart takes
// canonical ids, cart lines carry the retailer's variant id) and the offer facts that draw the line (picture, options, seller).
export type CatalogLine = { id: string; productId: string; productTitle?: string; category?: string; imageUrl?: string;
  options?: { size?: string; color?: string }; seller?: { id: string; name: string };
  delivery?: { feeMinor: number | null; minDays: number; maxDays: number } };
export async function catalogLinesByRetailerVariant(pool: Pool, scope: Scope, retailerIds: string[]) {
  const ids = [...new Set(retailerIds)].slice(0, 200);
  if (!ids.length) return new Map<string, CatalogLine>();
  return scoped(pool, scope, async db => {
    const result = await db.query(`SELECT canonical_id AS id, product_id, item, commercial_expires_at>now() AS fresh FROM variants
      WHERE item->>'variantId' = ANY($1::text[]) AND tombstone_revision IS NULL`, [ids]);
    return new Map<string, CatalogLine>(result.rows.map(row => {
      const item = row.item as CatalogItem;
      return [item.variantId, { id: row.id as string, productId: row.product_id as string,
        ...(item.productTitle ? { productTitle: item.productTitle } : {}), ...(item.category ? { category: item.category } : {}),
        ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}), ...(item.options ? { options: item.options } : {}),
        ...(item.seller ? { seller: item.seller } : {}),
        ...(item.delivery ? { delivery: { ...item.delivery, feeMinor: row.fresh ? item.delivery.feeMinor : null } } : {}) }];
    }));
  });
}

// Origins the retailer feed serves product pictures from, so the view's CSP allows exactly those and nothing else.
export async function catalogImageOrigins(pool: Pool, scope: Scope) {
  return scoped(pool, scope, async db => {
    const result = await db.query(`SELECT DISTINCT substring(item->>'imageUrl' from '^https://[^/?#]+') AS origin FROM variants
      WHERE tombstone_revision IS NULL LIMIT 6`);
    const origins = new Set<string>();
    for (const row of result.rows) { try { if (row.origin) origins.add(new URL(row.origin).origin); } catch { /* skip malformed origin */ } }
    return [...origins].filter(origin => origin.startsWith('https://')).slice(0, 5);
  });
}

export async function listCatalogItems(pool: Pool, scope: Scope, channel?: Channel) {
  return scoped(pool, scope, async db => {
    if (channel) await requireChannel(db, channel);
    // ponytail: bounded full scan serves the 60-variant demo; use product-key pagination when the catalog grows.
    const result = await db.query(`SELECT canonical_id AS id, product_id, source_id, item, mapping_id, generation, observed_at,
      commercial_expires_at, commercial_expires_at>now() AS fresh
      FROM variants WHERE tombstone_revision IS NULL AND descriptive_expires_at>now() AND ${VISIBLE_OFFER}
      ORDER BY product_id, source_id LIMIT 10001`);
    if (result.rows.length > 10000) throw new AppError('catalog_too_large', 503);
    const selling = await sellingFacts(db);
    return result.rows.map(row => publicItem(row, selling));
  });
}

// The categories this catalog really has right now, in the system taxonomy: each with its product count, the specific types inside
// it and the occasions its products suit. An agent reads this before it chooses a category, so it chooses among what exists instead
// of turning the shopper's own words into a category. Only offers shoppers may see are counted.
export type CatalogCategories = { total: number; uncategorised: number;
  categories: { name: string; label: string; googleCategory: { id: number; path: string } | null; products: number;
    types: { name: string; products: number }[]; occasions: { name: string; products: number }[] }[] };
export async function catalogCategories(pool: Pool, scope: Scope, channel?: Channel): Promise<CatalogCategories> {
  return scoped(pool, scope, async db => {
    if (channel) await requireChannel(db, channel);
    const rows = (await db.query(`SELECT max(item->>'category') AS category,max(item->'attributes'->>'type') AS type,
        (array_agg(item->'attributes'->'occasions'))[1] AS occasions
      FROM variants WHERE tombstone_revision IS NULL AND descriptive_expires_at>now() AND ${VISIBLE_OFFER}
      GROUP BY product_id LIMIT 10000`)).rows;
    const byCategory = new Map<string, { products: number; types: Map<string, number>; occasions: Map<string, number> }>();
    let uncategorised = 0;
    for (const row of rows) {
      if (!row.category) { uncategorised++; continue; }
      const entry = byCategory.get(row.category) ?? { products: 0, types: new Map(), occasions: new Map() };
      entry.products++;
      if (row.type) entry.types.set(row.type, (entry.types.get(row.type) ?? 0) + 1);
      for (const occasion of Array.isArray(row.occasions) ? row.occasions : []) entry.occasions.set(String(occasion), (entry.occasions.get(String(occasion)) ?? 0) + 1);
      byCategory.set(row.category, entry);
    }
    const ranked = (counts: Map<string, number>) => [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, products]) => ({ name, products }));
    const order = systemCategories as readonly string[];
    return { total: rows.length, uncategorised, categories: [...byCategory].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([name, entry]) => ({
      name, label: systemTaxonomy[name as SystemCategory]?.label ?? name,
      googleCategory: systemTaxonomy[name as SystemCategory]?.google ?? null, products: entry.products, types: ranked(entry.types), occasions: ranked(entry.occasions) })) };
  });
}
