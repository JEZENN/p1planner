/* ═══════════════════════════════════════════════════════════════════════
   PAIEMENT MENSUEL INACHEVÉ — reprise du même paiement
   Vrai code de functions/index.js (createCheckoutSession + stripeWebhook),
   émulateur Firestore, Stripe simulé (test/lib/referral-harness.mjs) avec
   vraie vérification de signature de webhook.
   Cas : la validation 3D Secure échoue -> abonnement 'incomplete', rien de
   prélevé. Un nouveau clic sur « Souscrire » (Mensuel) renvoie vers CE
   paiement (session ouverte, sinon facture ouverte), ne crée jamais un
   second abonnement et ne débloque rien quand un abonnement est en cours.
   ═══════════════════════════════════════════════════════════════════════ */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import admin from "firebase-admin";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import {
  S, resetStripe, db, clearFirestore, seedEntitlement, seedBillingPrivate,
  getEntitlement, callCheckout, fireWebhook, errorCode
} from "./lib/referral-harness.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UID = "U_RESUME";
const CUS = "cus_1";
const inDays = (d) => Math.floor((Date.now() + d * 86400000) / 1000);
const past = (d) => admin.firestore.Timestamp.fromDate(new Date(Date.now() - d * 86400000));

let rulesEnv;

/* Accès en écriture avec les VRAIES règles : écrit un document réservé aux comptes autorisés. */
async function canWrite(uid) {
  const ctx = rulesEnv.authenticatedContext(uid, { email_verified: true });
  try {
    await setDoc(doc(ctx.firestore(), `users/${uid}/settings/preferences`), { probe: true });
    return true;
  } catch (e) {
    return false;
  }
}

/* Compte dont l'essai est terminé, client Stripe déjà connu. */
async function seed() {
  await seedEntitlement(UID, { status: "expired", trialEndsAt: past(3), writeAccessUntil: past(3), planType: null });
  await seedBillingPrivate(UID, { stripeCustomerId: CUS });
}

const INVOICE = { id: "in_1", status: "open", hosted_invoice_url: "https://invoice.stripe.test/in_1" };
function putSub(over) {
  const sub = Object.assign({
    id: "sub_inc", object: "subscription", status: "incomplete", customer: CUS,
    metadata: { firebaseUID: UID, planType: "monthly" }, cancel_at_period_end: false,
    items: { data: [{ current_period_end: inDays(30) }] }, latest_invoice: INVOICE
  }, over || {});
  S.subs[sub.id] = sub;
  return sub;
}

describe("PAIEMENT MENSUEL INACHEVÉ — reprise", function () {
  this.timeout(60000);

  before(async () => {
    rulesEnv = await initializeTestEnvironment({
      projectId: process.env.GCLOUD_PROJECT,
      firestore: { rules: readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"), host: "127.0.0.1", port: 8280 }
    });
  });
  after(async () => { if (rulesEnv) await rulesEnv.cleanup(); });
  beforeEach(async () => { await clearFirestore(); resetStripe(); });

  it("1. session Checkout encore ouverte : même page de paiement, aucune nouvelle session", async () => {
    await seed();
    const first = await callCheckout(UID, { planType: "monthly" });
    assert.equal(S.created.length, 1);
    putSub();
    const r = await fireWebhook("customer.subscription.created", S.subs.sub_inc);
    assert.equal(r.status, 200, String(r.body));
    const ent = await getEntitlement(UID);
    assert.equal(ent.status, "payment_issue");
    assert.equal(ent.stripeStatus, "incomplete");
    assert.equal(await canWrite(UID), false, "incomplete ne donne aucun accès");

    const lockBefore = (await db.doc(`billingLocks/${UID}`).get()).data();
    const again = await callCheckout(UID, { planType: "monthly" });
    assert.equal(again.url, first.url);
    assert.equal(again.resumed, "checkout");
    assert.equal(again.reused, true);
    assert.equal(S.created.length, 1, "aucune deuxième session");
    const lockAfter = (await db.doc(`billingLocks/${UID}`).get()).data();
    assert.deepEqual(lockAfter, lockBefore, "le verrou n'est pas modifié");
    assert.equal(S.updated.length, 0, "aucun abonnement modifié ni annulé");
  });

  it("2. session fermée + abonnement incomplete : URL de la facture ouverte", async () => {
    await seed();
    putSub();
    const r = await callCheckout(UID, { planType: "monthly" });
    assert.equal(r.url, "https://invoice.stripe.test/in_1");
    assert.equal(r.resumed, "invoice");
    assert.equal(r.id, "in_1");
    assert.equal(S.created.length, 0);
  });

  it("3. session expirée côté Stripe, verrou encore là : facture, pas la session morte", async () => {
    await seed();
    await callCheckout(UID, { planType: "monthly" });
    S.sessions.cs_AUDIT_1.status = "expired";
    putSub();
    const r = await callCheckout(UID, { planType: "monthly" });
    assert.equal(r.resumed, "invoice");
    assert.equal(S.created.length, 1);
  });

  it("4. incomplete + un abonnement actif : toujours bloqué", async () => {
    await seed();
    putSub();
    putSub({ id: "sub_act", status: "active" });
    assert.equal(await errorCode(callCheckout(UID, { planType: "monthly" })), "already-exists");
    assert.equal(S.created.length, 0);
  });

  it("5. incomplete dont la facture n'est pas ouverte : blocage habituel", async () => {
    await seed();
    putSub({ latest_invoice: Object.assign({}, INVOICE, { status: "void" }) });
    assert.equal(await errorCode(callCheckout(UID, { planType: "monthly" })), "already-exists");
    assert.equal(S.created.length, 0);
  });

  it("6. incomplete_expired : nouveau paiement normal", async () => {
    await seed();
    putSub({ status: "incomplete_expired" });
    const r = await callCheckout(UID, { planType: "monthly" });
    assert.ok(!r.resumed);
    assert.equal(S.created.length, 1);
  });

  it("7. aucun abonnement : inchangé", async () => {
    await seed();
    const r = await callCheckout(UID, { planType: "monthly" });
    assert.ok(!r.resumed);
    assert.equal(r.reused, false);
    assert.equal(S.created.length, 1);
  });

  it("8. paiement unique pendant un Mensuel inachevé : toujours bloqué", async () => {
    await seed();
    putSub();
    assert.equal(await errorCode(callCheckout(UID, { planType: "onetime", months: 3 })), "already-exists");
    assert.equal(S.created.length, 0);
  });

  it("9. paiement repris puis validé : status active, accès en écriture accordé par les règles", async () => {
    await seed();
    await callCheckout(UID, { planType: "monthly" });
    putSub();
    await fireWebhook("customer.subscription.created", S.subs.sub_inc);
    assert.equal(await canWrite(UID), false);
    const resumed = await callCheckout(UID, { planType: "monthly" });
    assert.equal(resumed.resumed, "checkout");
    S.subs.sub_inc.status = "active";
    const r = await fireWebhook("customer.subscription.updated", S.subs.sub_inc);
    assert.equal(r.status, 200, String(r.body));
    const ent = await getEntitlement(UID);
    assert.equal(ent.status, "active");
    assert.equal(ent.stripeStatus, "active");
    assert.equal(await canWrite(UID), true);
  });

  it("bonus. erreur Stripe à la liste : comportement inchangé (pas de reprise, erreur propagée comme avant)", async () => {
    await seed();
    putSub();
    S.failList = true;
    const code = await errorCode(callCheckout(UID, { planType: "monthly" }));
    assert.notEqual(code, null);
    assert.equal(S.created.length, 0);
  });

  it("bonus. past_due : jamais repris (blocage habituel) et stripeStatus mémorisé", async () => {
    await seed();
    putSub({ status: "past_due" });
    await fireWebhook("customer.subscription.updated", S.subs.sub_inc);
    const ent = await getEntitlement(UID);
    assert.equal(ent.status, "payment_issue");
    assert.equal(ent.stripeStatus, "past_due");
    assert.ok(ent.paymentIssueGraceUntil, "le délai de grâce reste posé pour past_due");
    assert.equal(await errorCode(callCheckout(UID, { planType: "monthly" })), "already-exists");
  });
});
