# A shop without a website takes orders paid on delivery

This extends [ADR 0007](0007-retailer-hosted-checkout.md) and [ADR 0013](0013-where-a-buyer-finishes-an-order.md). A shop in `showmeout` order mode had nowhere to receive an order: the hosted page confirmed a synthetic order at once, and nobody accepted, priced or shipped it.

**The checkout page sends a request.** The buyer types name, phone, email, address and a note, proves the email address with a six-digit code (10 minutes, 5 guesses) and sends. Nothing is paid online. `retailerServer({payOnDelivery})` turns this on. Without a mailer the old synthetic confirmation stays, because a buyer who gets no email could never answer.

**The buyer agrees to the final price.** Item prices are the ones on the checkout page. The shop may only add a delivery fee and a message, or turn the order down with a reason. The buyer then agrees or cancels, and only after that can the shop mark the parcel as sent.

| Stage | Who moves it on | If nobody does |
|---|---|---|
| `requested` | shop: `accept` with a fee, or `reject` | `expired` after 48 hours |
| `awaiting_buyer` | buyer: agree or cancel | `expired` after 48 hours |
| `agreed` | shop: `ship`, or `reject`; buyer: cancel | stays open |
| `shipped` | buyer: received; shop: `reject` (`undelivered`, the parcel came back) | reminder after 3 days, `received` after 7 days unless a complaint waits for an answer |

`received`, `rejected`, `canceled`, `expired` and `undelivered` are final. The times are in `codTimes`. Every change carries the revision the person saw, so two people never both answer one step.

**The order link is the buyer's account.** Each email carries its own random code, and the database keeps only hashes. The link shows, cancels, agrees, confirms and complains (up to 5 times). It stops 30 days after the order ends. A new one goes only to the email address that was proven, and revokes the older ones. The chats show the stage and the order code, never the link or the recipient.

**The orders live in the commerce engine**, with the cart and price checks they come from. The Portal reads and acts through the API (`GET /admin/cod-orders`, `POST /admin/cod-orders/:id`), which gives a shop its own orders only. Retailer staff handle every order. The super admin handles only sellers that have no registered shop, so a platform administrator does not read a shop's buyers. ShowMeOut keeps the stage and total in `retailer_order_summaries` and polls `/commerce/cod-orders/changes` every 30 seconds. An order counts as a sale from `agreed`.

**Email.** `SMTP_*` in `.env` sends real mail. Without it, `dev:live` shows every mail in a test mailbox on `127.0.0.1:3104`, reachable from this computer only. Mail is queued in the transaction of the change it is about and retried, so a mail server that is down never undoes a step; the Portal then says that the buyer was not reached.

A shop with its own website is unchanged: it takes the order there. Tests: `tests/cod-orders.test.ts`, `tests/cod-orders-portal.test.ts`, `tests/cod-orders-chat.test.ts`.
