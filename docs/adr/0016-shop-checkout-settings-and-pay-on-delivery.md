# Each shop sets how it sells, and the buyer sees the whole amount before ordering

Short note of what was built. It replaces [ADR 0014](0014-pay-on-delivery-through-an-order-link.md), where the shop typed a fee for each order. The other documents still describe the older flow.

- **Two ways to sell**, on the same product file. Through ShowMeOut: the shop sets its address, delivery area, fees, seven policies and a proven order email. On its own website: the shop proves its domain, and buyers go to the exact product page.
- **One order page for several shops.** The buyer sees goods, fee and total for each shop, proves the email with one code, and each shop gets its own order.
- **The shop** confirms, lowers or rejects, then ships. Only a lower quantity or a dropped line needs the buyer's yes. The total never rises.
- **Complaints** go to the shop and ShowMeOut. Only the buyer or ShowMeOut closes one.
- **Times** (`codTimes`, proposals from the plan): 24 hours for the shop and for the buyer, 48 hours to answer a complaint, 7 days until a delivered order completes.
- **Switches:** `COD_NEW_ORDERS=off` stops new orders only. `SUPER_ADMIN_EMAILS` hears about complaints.
- **After the upgrade** every shop has to finish its settings or prove its domain before it sells again. The demo shops and HeyCupie do this by themselves.
