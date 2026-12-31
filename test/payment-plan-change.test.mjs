/* ═══════════════════════════════════════════════════════════════════════
   CHANGEMENT DE FORMULE OU DE DURÉE pendant qu'une page de paiement est ouverte
   Vrai code de functions/index.js, émulateur Firestore, Stripe simulé
   (test/lib/referral-harness.mjs). Règle vérifiée partout : jamais deux
   sessions payables en même temps.
   ═══════════════════════════════════════════════════════════════════════ */
import assert from "node:assert/strict";
import {
  S, resetStripe, db, clearFirestore, seedEntitlement, seedBillingPrivate,
  callCheckout, fireWebhook, errorCode
} from "./lib/referral-harness.mjs";

const UID = "U_CHANGE";
const M12 = { planType: "onetime", months: 12 };
const M6 = { planType: "onetime", months: 6 };
const MENSUEL = { planType: "monthly" };

const ouvertes = () => Object.values(S.sessions).filter((x) => x.status === "open");
const verrou = async () => (await db.doc(`billingLocks/${UID}`).get()).data();

describe("CHANGEMENT DE FORMULE — page de paiement déjà ouverte", function () {
  this.timeout(60000);

  beforeEach(async () => {
    await clearFirestore(); resetStripe();
    await seedEntitlement(UID);
    await seedBillingPrivate(UID, { stripeCustomerId: "cus_1" });
  });

  it("1. paiement unique → Mensuel → paiement unique : jamais bloqué, une seule session payable", async () => {
    for (const achat of [M12, MENSUEL, M12]) {
      const r = await callCheckout(UID, achat);
      assert.ok(r.url);
      assert.deepEqual(ouvertes().map((x) => x.id), [r.id]);
      assert.equal(ouvertes()[0].metadata.planType, achat.planType);
      assert.equal((await verrou()).checkoutSessionId, r.id);
    }
    assert.equal(S.expired.length, 2);
  });

  it("2. 12 mois puis 6 mois : nouvelle page, au montant et à la durée de 6 mois", async () => {
    const a = await callCheckout(UID, M12);
    const b = await callCheckout(UID, M6);
    assert.notEqual(b.url, a.url, "l'ancienne page (12 mois) est resservie");
    assert.equal(b.reused, false);
    const s = S.sessions[b.id];
    assert.equal(s.metadata.months, "6");
    assert.equal(s.amount_total, s.params.line_items[0].price_data.unit_amount);
    assert.ok(s.amount_total < S.sessions[a.id].amount_total);
    assert.deepEqual(S.expired, [a.id]);
    assert.deepEqual(ouvertes().map((x) => x.id), [b.id]);
  });

  it("3. 12 mois deux fois, et Mensuel deux fois : même page réutilisée", async () => {
    const a = await callCheckout(UID, M12);
    const b = await callCheckout(UID, M12);
    assert.equal(b.url, a.url); assert.equal(b.reused, true);
    assert.equal(S.created.length, 1); assert.equal(S.expired.length, 0);
    const c = await callCheckout(UID, MENSUEL);
    const d = await callCheckout(UID, MENSUEL);
    assert.equal(d.url, c.url); assert.equal(d.reused, true);
    assert.equal(S.created.length, 2);
  });

  it("4. montant ou durée inconnus chez Stripe : achat considéré comme différent", async () => {
    for (const efface of [(s) => { delete s.metadata.months; }, (s) => { s.amount_total = null; }]) {
      const a = await callCheckout(UID, M12);
      efface(S.sessions[a.id]);
      const b = await callCheckout(UID, M12);
      assert.notEqual(b.id, a.id);
      assert.deepEqual(ouvertes().map((x) => x.id), [b.id]);
    }
  });

  it("5. annulation refusée par Stripe : blocage, rien de créé, verrou intact", async () => {
    const a = await callCheckout(UID, M12);
    const avant = await verrou();
    S.failExpire = new Error("processing");
    for (const achat of [MENSUEL, M6]) {
      await assert.rejects(callCheckout(UID, achat), (e) => e.code === "already-exists" && /en cours de traitement/.test(e.message));
    }
    assert.equal(S.created.length, 1);
    assert.deepEqual(await verrou(), avant);
    assert.equal((await verrou()).checkoutSessionId, a.id);
  });

  it("6. session payée entre la lecture et l'annulation : blocage, rien de créé", async () => {
    const a = await callCheckout(UID, M12);
    S.beforeExpire = (id) => { S.sessions[id].status = "complete"; };
    assert.equal(await errorCode(callCheckout(UID, MENSUEL)), "already-exists");
    assert.equal(S.created.length, 1);
    assert.equal((await verrou()).checkoutSessionId, a.id);
  });

  it("7. session expirée d'elle-même entre la lecture et l'annulation : la nouvelle page est créée", async () => {
    const a = await callCheckout(UID, M12);
    S.beforeExpire = (id) => { S.sessions[id].status = "expired"; };
    const b = await callCheckout(UID, MENSUEL);
    assert.notEqual(b.id, a.id);
    assert.deepEqual(ouvertes().map((x) => x.id), [b.id]);
  });

  it("8. relecture de la session impossible (panne) : blocage ; session introuvable : nouvelle page", async () => {
    const a = await callCheckout(UID, M12);
    S.failSession = Object.assign(new Error("indisponible"), { code: "api_error", statusCode: 500 });
    assert.equal(await errorCode(callCheckout(UID, M6)), "already-exists");
    assert.equal(S.created.length, 1);
    assert.equal((await verrou()).checkoutSessionId, a.id);
    S.failSession = null;
    delete S.sessions[a.id];
    assert.ok((await callCheckout(UID, M6)).url);
  });

  it("9. « expired » tardif de l'ancienne session : le verrou de la nouvelle reste", async () => {
    const a = await callCheckout(UID, M12);
    const b = await callCheckout(UID, MENSUEL);
    const r = await fireWebhook("checkout.session.expired", { id: a.id, object: "checkout.session", client_reference_id: UID, metadata: { firebaseUID: UID, planType: "onetime" } });
    assert.equal(r.status, 200, String(r.body));
    assert.equal((await verrou()).checkoutSessionId, b.id);
  });

  it("10. deux clics en même temps : une seule session payable à la fin", async () => {
    for (let i = 0; i < 4; i++) {
      await clearFirestore(); resetStripe();
      await seedEntitlement(UID); await seedBillingPrivate(UID, { stripeCustomerId: "cus_1" });
      if (i % 2) await callCheckout(UID, M12);
      const r = await Promise.all([errorCode(callCheckout(UID, MENSUEL)), errorCode(callCheckout(UID, M6))]);
      assert.ok(r.includes(null), "les deux clics ont échoué : " + r);
      assert.ok(r.every((c) => c === null || c === "already-exists"), String(r));
      const n = ouvertes().length;
      assert.equal(n, 1, `tour ${i} : ${n} sessions payables, réponses ${r}`);
    }
  });
});
