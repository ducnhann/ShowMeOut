import type {Pool} from 'pg';
export async function seedPreviewBudget(admin:Pool,maximum=false){
  await admin.query("UPDATE portal_rows SET price=150000,product_url='https://retailer.example/product?padding='||repeat('a',1800),image_url='https://retailer.example/image?padding='||repeat('b',1800);INSERT INTO portal_rows SELECT 'extra-'||i,'extra-'||i,'Valid shirt '||i,150000,'VND','available','https://retailer.example/product?padding='||repeat('a',1800),'https://retailer.example/image?padding='||repeat('b',1800),1,'PRIVATE_DB_SENTINEL' FROM generate_series(1,98) i");
  if(maximum)await admin.query(`WITH numbered AS(SELECT ctid,row_number() OVER(ORDER BY variant_id)-1 AS n FROM portal_rows)
    UPDATE portal_rows r SET title=repeat(chr(1),200),variant_id=repeat(chr(1),118)||chr(14+(n/18)::int)||chr(14+(n%18)::int),
    price=9007199254740991,stock='unavailable',revision=9007199254740991,
    product_url='https://retailer.example/product?padding='||repeat('a',2048-length('https://retailer.example/product?padding=')),
    image_url='https://retailer.example/image?padding='||repeat('b',2048-length('https://retailer.example/image?padding=')) FROM numbered WHERE r.ctid=numbered.ctid;
    UPDATE portal_revision SET revision=9007199254740991`);
}
