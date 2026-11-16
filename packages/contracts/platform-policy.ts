// ShowMeOut's own terms, shown wherever a shopper asks what the platform promises: the web agent and the Claude view.
// They belong to the platform, not to any shop, so they ship with the code and need no network read. Each shop's own shipping,
// returns and contact text lives with that shop and appears on its checkout page, where the buyer confirms the order.
// Plain text only: every title and line is rendered with textContent, never as markup.
export type PlatformPolicySection = { title: string; lines: string[] };
export const platformPolicyVersion = '2026-11-16';
export const platformPolicyTitle = 'ShowMeOut terms';
export const platformPolicyLead = 'What ShowMeOut is responsible for, and what each shop is responsible for.';
export const platformPolicy: PlatformPolicySection[] = [
  { title: 'What ShowMeOut does', lines: [
    'ShowMeOut is a shopping assistant over the catalogues of shops that join the platform. We show products, keep your basket and hand you to the shop to confirm the order.',
    'We never sell anything ourselves. The sales contract is between you and the shop you buy from.'] },
  { title: 'Orders and payment', lines: [
    'Adding to the basket reserves nothing. An order exists only after you confirm it on the shop’s own page.',
    'This is a synthetic demonstration: no payment is taken and no real goods are shipped.'] },
  { title: 'Prices and availability', lines: [
    'Prices and stock are snapshots from the shop, refreshed regularly. The shop checks both again before it accepts an order, so the price on its page is the one that counts.',
    'When a snapshot is older than fifteen minutes we hide the price instead of showing one we cannot stand behind.'] },
  { title: 'Delivery, returns and exchanges', lines: [
    'Each shop sets its own delivery fee, delivery time and return window. You see that shop’s terms on its checkout page before you confirm.',
    'Requests to return or exchange go to the shop that sold the item. ShowMeOut passes nothing on for you.'] },
  { title: 'Your data', lines: [
    'Shopping as a guest needs no account. Your conversation and basket live in your browser session and are deleted when it ends.',
    'Recipient details are typed on the shop’s page and go to that shop. The assistant never asks for card numbers, passwords or one-time codes.'] },
  { title: 'The assistant', lines: [
    'The assistant answers from what the catalogue states. It can be wrong about anything the catalogue does not say, so treat its words as help, not as a promise.',
    'It never buys for you: every change to the basket and every order is a button you press yourself.'] },
  { title: 'Complaints', lines: [
    'About a product, a delivery or a refund: contact the shop, whose details are on its checkout page.',
    'About ShowMeOut itself: support@showmeout.example.'] },
];
