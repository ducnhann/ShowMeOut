-- Example for a shop whose PostgreSQL database has products, variants, inventory and prices.
-- Run as the owner of those tables. Change the table and column names on the right to yours; keep the names after AS.
-- It adds one schema with two views and one role. It changes no table and writes no data.
BEGIN;

CREATE SCHEMA showmeout;

-- One row per variant that shoppers may see. Leave out products that must not be public.
CREATE VIEW showmeout.catalog AS
SELECT p.code                                                        AS ma_san_pham,
       v.sku                                                         AS ma_bien_the,   -- permanent: a removed code can never come back
       concat_ws(' ', p.name, v.size, v.color)                       AS ten,
       c.price                                                       AS gia_ban,       -- whole VND: integer or numeric without decimals
       'VND'                                                         AS tien_te,
       CASE WHEN i.quantity > 0 THEN 'con_hang' ELSE 'tam_het' END    AS ton_kho,
       'https://shop.example/products/' || p.code                    AS url,           -- https only
       p.image_url                                                   AS anh,           -- https only
       (extract(epoch FROM transaction_timestamp()) * 1000)::bigint  AS revision,
       p.name                                                        AS ten_san_pham,  -- optional from here: leave the column out
       p.category                                                    AS danh_muc,      -- here and in CATALOG_COLUMNS if you have none
       v.size                                                        AS kich_co,
       v.color                                                       AS mau
FROM products p
JOIN variants v ON v.product_id = p.id
JOIN prices c ON c.variant_id = v.id
LEFT JOIN inventory i ON i.variant_id = v.id
WHERE p.published;

-- The adapter reads both views in one transaction, so both see the same time. Every read is a newer revision, and no trigger is
-- needed. Keep the database server's clock synchronized: if it moves back, updates are refused until it catches up.
CREATE VIEW showmeout.catalog_revision AS
SELECT (extract(epoch FROM transaction_timestamp()) * 1000)::bigint AS revision;

-- The adapter's role can read the two views and nothing else. Set its password afterwards with: \password showmeout_reader
CREATE ROLE showmeout_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
GRANT USAGE ON SCHEMA showmeout TO showmeout_reader;
GRANT SELECT ON showmeout.catalog, showmeout.catalog_revision TO showmeout_reader;
-- PostgreSQL 14 and older let every role create tables in public, and the adapter refuses such a role.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

COMMIT;
