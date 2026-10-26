BEGIN;
-- The demo store policies are now seeded in English (007). A database seeded with the earlier demo text gets the English text too,
-- but only while the retailer has not edited it: the row must still be revision 1 with the original shipping text (compared by hash,
-- ignoring CR so a Windows checkout of 007 matches). Edited policies are left as they are.
UPDATE store_policies SET revision=revision+1,updated_at=now(),
  shipping=$$Nationwide delivery. Each seller's delivery fee and estimated time are shown on the product and confirmed again on the shop's checkout page.
Orders are packed within 1 working day after confirmation. Each seller ships its own order separately.$$,
  returns=$$Returns within 7 days of delivery if the item still has its tags and labels and has not been used.
Manufacturing defects and wrong styles or sizes are exchanged free of charge. Underwear and end-of-season sale items cannot be returned.$$,
  contact=$$Customer support: support@demo-shop.example (8:00–21:00 every day). This is a simulated shop; there is no physical store.$$,
  faq=$$[{"question":"How do I pay?","answer":"This is a simulated shop: orders are confirmed on the shop's page and no payment is collected."},
    {"question":"Do I need an account?","answer":"Not to browse and choose products. Recipient details are entered only on the shop's checkout page."},
    {"question":"How do I choose the right size?","answer":"Each product lists the sizes available. If it does not fit, you can exchange the size within 7 days under the returns policy."},
    {"question":"Can I cancel my order?","answer":"You can cancel before the order is packed by contacting customer support."}]$$
WHERE singleton AND revision=1 AND md5(replace(shipping,E'\r',''))='fa796538598338aafcb8985020edbaee';
COMMIT;
