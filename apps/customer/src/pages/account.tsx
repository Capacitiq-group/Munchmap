/**
 * Account (iteration 3 §10, extended in iteration 6 §B5–§B7):
 *  - profile fields + referral code;
 *  - notification preferences (users.email_order_updates default ON /
 *    email_promotions default OFF) persisted through updateNotificationPrefsFn;
 *  - saved addresses: FULL CRUD against customer_addresses (user-scoped
 *    rules) via the signed-in PocketBase client — replaces the old
 *    localStorage address book;
 *  - payment methods: display-only card UI with the vaulting honesty line —
 *    no card data is stored by NUMO, and no vault exists yet.
 */
import { Link } from "@tanstack/react-router";
import { savedCardsFn, removeSavedCardFn, setDefaultCardFn } from "../server/payment-methods.js";
import { useEffect, useState } from "react";
import { Card, Field, Input, Button } from "@numo/ui";
import { useCustomerAuth, signOut, currentCustomerToken } from "../lib/auth";
import { getPb } from "../lib/pocketbase";
import { AuthGate } from "../components/auth-gate";
import {
  fetchSavedAddresses,
  saveAddress,
  deleteAddress,
  buildAddressPayload,
  makeAddressRecord,
  type CustomerAddress,
} from "../lib/addresses";
import { updateNotificationPrefsFn } from "../server/notifications";
import { isSessionExpiredError, sessionExpiredRedirect } from "../lib/routing";
import { enablePush, pushCleanupOnSignOut, type PushEnableOutcome } from "../lib/pwa";

const CARD_VAULTING_NOTICE =
  "Each payment re-enters card details via Paystack unless you check out with a saved card. Card data is vaulted by Paystack — NUMO stores only the last 4 digits, brand and expiry.";

interface AddressDraft {
  id?: string;
  label: string;
  addressLine1: string;
  suburb: string;
  city: string;
  contactName: string;
  contactPhone: string;
  notes: string;
  isDefault: boolean;
}

const EMPTY_DRAFT: AddressDraft = {
  label: "",
  addressLine1: "",
  suburb: "",
  city: "",
  contactName: "",
  contactPhone: "",
  notes: "",
  isDefault: false,
};

interface SavedCard {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  isDefault: boolean;
}

export function AccountPage() {
  const { user } = useCustomerAuth();
  const [name, setName] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [referralCode, setReferralCode] = useState("");
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  // Notification preferences (iteration 6 §B5) — launch defaults mirror the
  // registration server fn: order updates ON, promotions OFF.
  const [emailOrderUpdates, setEmailOrderUpdates] = useState(true);
  const [emailPromotions, setEmailPromotions] = useState(false);
  const [prefsMessage, setPrefsMessage] = useState<string | null>(null);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [draft, setDraft] = useState<AddressDraft>(EMPTY_DRAFT);
  const [editingAddress, setEditingAddress] = useState(false);
  const [addressMessage, setAddressMessage] = useState<string | null>(null);
  // Saved cards (iteration-8 §2): Paystack authorization metadata only.
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);

  const loadSavedCards = async () => {
    if (!user) return;
    try {
      const result = await savedCardsFn({ data: { token: (await getPb().collection("users").authRefresh()).token } });
      if (result.ok) setSavedCards(result.cards);
    } catch {
      setSavedCards([]);
    }
  };

  const remove = async (cardId: string) => {
    try {
      await removeSavedCardFn({ data: { token: (await getPb().collection("users").authRefresh()).token, cardId } });
      await loadSavedCards();
    } catch {
      setProfileMessage("Could not remove the card — try again.");
    }
  };

  const setDefault = async (cardId: string) => {
    try {
      await setDefaultCardFn({ data: { token: (await getPb().collection("users").authRefresh()).token, cardId } });
      await loadSavedCards();
    } catch {
      setProfileMessage("Could not set the default card — try again.");
    }
  };

  useEffect(() => {
    if (!user) return;
    void loadSavedCards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    const pb = getPb();
    pb.collection("users")
      .getOne(user.id)
      .then((record: Record<string, unknown>) => {
        setMarketingOptIn(record.marketing_opt_in === true);
        setReferralCode(String(record.referral_code ?? ""));
        setName(String(record.name ?? ""));
        // Defaults match registration (order updates true, promotions false).
        setEmailOrderUpdates(record.email_order_updates !== false);
        setEmailPromotions(record.email_promotions === true);
      })
      .catch(() => undefined);
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    void fetchSavedAddresses().then(setAddresses);
  }, [user?.id]);

  if (!user) {
    return <AuthGate currentPath="/account" />;
  }

  async function handleSessionExpiry(err: unknown): Promise<boolean> {
    if (!isSessionExpiredError(err)) return false;
    const href = sessionExpiredRedirect(err, "/account");
    if (href) window.location.assign(href);
    return true;
  }

  async function saveProfile() {
    const pb = getPb();
    try {
      await pb.collection("users").update(user!.id, {
        name: name.trim(),
        marketing_opt_in: marketingOptIn,
      });
      setProfileMessage("Profile saved.");
    } catch (err) {
      setProfileMessage(err instanceof Error ? err.message : "Could not save the profile.");
    }
  }

  async function savePrefs() {
    const token = currentCustomerToken();
    if (!token) return;
    try {
      const outcome = await updateNotificationPrefsFn({
        data: { token, emailOrderUpdates, emailPromotions },
      });
      setPrefsMessage(outcome.ok ? "Preferences saved." : outcome.message ?? "Could not save the preferences.");
    } catch (err) {
      if (await handleSessionExpiry(err)) return;
      setPrefsMessage(err instanceof Error ? err.message : "Could not save the preferences.");
    }
  }

  async function submitAddress() {
    const built = buildAddressPayload({
      label: draft.label,
      addressLine1: draft.addressLine1,
      suburb: draft.suburb,
      city: draft.city,
      contactName: draft.contactName,
      contactPhone: draft.contactPhone,
      notes: draft.notes,
      isDefault: draft.isDefault,
    });
    if (!built.ok) {
      setAddressMessage(built.error);
      return;
    }
    const res = await saveAddress(built.payload, draft.id);
    if (res.ok) {
      setAddresses(await fetchSavedAddresses());
      setDraft(EMPTY_DRAFT);
      setEditingAddress(false);
      setAddressMessage("Address saved.");
    } else {
      if (await handleSessionExpiry(res.error)) return;
      setAddressMessage(res.error ?? "Could not save the address.");
    }
  }

  async function removeAddress(id: string) {
    const res = await deleteAddress(id);
    if (res.ok) {
      setAddresses(await fetchSavedAddresses());
      setAddressMessage("Address removed.");
    } else {
      setAddressMessage(res.error ?? "Could not remove the address.");
    }
  }

  async function makeDefault(id: string) {
    const res = await saveAddress({ is_default: true }, id);
    if (res.ok) {
      setAddresses(await fetchSavedAddresses());
      setAddressMessage("Default address updated.");
    } else {
      setAddressMessage(res.error ?? "Could not update the default.");
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold text-ink">Account</h1>
      <p className="mt-1 text-sm text-ink-soft">{user.email}</p>

      <Card className="mt-6">
        <h2 className="text-lg font-semibold text-ink">Profile</h2>
        <div className="mt-3 flex flex-col gap-3">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-ink-deep">
            <input type="checkbox" checked={marketingOptIn} onChange={(e) => setMarketingOptIn(e.target.checked)} />
            Send me deals and product updates
          </label>
          <button
            type="button"
            onClick={() => void saveProfile()}
            className="w-fit rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Save profile
          </button>
          {profileMessage ? <p className="text-sm text-ink-soft-2">{profileMessage}</p> : null}
        </div>
      </Card>

      <Card className="mt-4">
        <div className="flex flex-wrap gap-3 text-sm">
          <Link to="/account/security" className="font-medium text-brand hover:underline">Account security (2-factor)</Link>
          <Link to="/vouchers" className="font-medium text-brand hover:underline">Vouchers</Link>
          <Link to="/my-reviews" className="font-medium text-brand hover:underline">My reviews</Link>
          <Link to="/messages" className="font-medium text-brand hover:underline">Messages</Link>
          <Link to="/support-requests" className="font-medium text-brand hover:underline">My support requests</Link>
        </div>
        <h2 className="text-lg font-semibold text-ink">Notification preferences</h2>
        <div className="mt-3 flex flex-col gap-2">
          <label className="flex items-center gap-2 text-sm text-ink-deep" data-pref="email_order_updates">
            <input
              type="checkbox"
              checked={emailOrderUpdates}
              onChange={(e) => setEmailOrderUpdates(e.target.checked)}
            />
            Order updates (email) — receipts, status changes
            <span className="text-xs text-ink-mute">default on</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-deep" data-pref="email_promotions">
            <input
              type="checkbox"
              checked={emailPromotions}
              onChange={(e) => setEmailPromotions(e.target.checked)}
            />
            Promotions (email) — deals and platform news
            <span className="text-xs text-ink-mute">default off</span>
          </label>
          <button
            type="button"
            onClick={() => void savePrefs()}
            className="w-fit rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Save preferences
          </button>
          {prefsMessage ? <p className="text-sm text-ink-soft-2">{prefsMessage}</p> : null}
        </div>

        {/* Push notifications (iteration-9): opt-in per device; skipped
            quietly when the deployment has no VAPID keys configured. */}
        <PushEnableRow />
      </Card>

      <Card className="mt-4">
        <h2 className="text-lg font-semibold text-ink">Referral code</h2>
        <p className="mt-2 font-mono text-xl font-bold text-brand">{referralCode || "—"}</p>
        <p className="mt-1 text-xs text-ink-soft">
          Friends who register with this code get matched to you when they place qualifying orders.
        </p>
      </Card>

      <Card className="mt-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-ink">Saved addresses</h2>
          {!editingAddress ? (
            <button
              type="button"
              onClick={() => {
                setDraft(EMPTY_DRAFT);
                setEditingAddress(true);
              }}
              className="rounded-lg border border-brand px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft"
            >
              Add address
            </button>
          ) : null}
        </div>
        <p className="mt-1 text-xs text-ink-mute">
          Stored on your account (customer_addresses) — available on every device you sign in to,
          and offered as prefill at checkout.
        </p>
        {addressMessage ? <p className="mt-2 text-sm text-ink-soft-2">{addressMessage}</p> : null}
        <div className="mt-3 flex flex-col gap-2">
          {addresses.length === 0 ? (
            <p className="text-sm text-ink-soft">No saved addresses yet — add one to speed up delivery checkout.</p>
          ) : null}
          {addresses.map((a) => (
            <div key={a.id} className="flex items-start justify-between gap-2 rounded-lg border border-line px-3 py-2 text-sm">
              <div>
                <p className="font-medium text-ink">
                  {a.label}
                  {a.isDefault ? (
                    <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">Default</span>
                  ) : null}
                </p>
                <p className="text-ink-soft">
                  {a.addressLine1}
                  {a.suburb ? `, ${a.suburb}` : ""}, {a.city}
                </p>
                {a.contactName || a.contactPhone ? (
                  <p className="text-xs text-ink-mute">
                    {[a.contactName, a.contactPhone].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                {a.notes ? <p className="text-xs text-ink-mute">{a.notes}</p> : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {!a.isDefault ? (
                  <button type="button" onClick={() => void makeDefault(a.id)} className="text-xs font-medium text-brand hover:underline">
                    Set default
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setDraft({
                      id: a.id,
                      label: a.label,
                      addressLine1: a.addressLine1,
                      suburb: a.suburb,
                      city: a.city,
                      contactName: a.contactName,
                      contactPhone: a.contactPhone,
                      notes: a.notes,
                      isDefault: a.isDefault,
                    });
                    setEditingAddress(true);
                  }}
                  className="text-xs font-medium text-ink-soft-2 hover:underline"
                >
                  Edit
                </button>
                <button type="button" onClick={() => void removeAddress(a.id)} className="text-xs text-ink-mute hover:text-red-600">
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
        {editingAddress ? (
          <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Input placeholder="Label (Home, Work…)" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
              <Input placeholder="City*" value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} />
              <Input placeholder="Street address*" value={draft.addressLine1} onChange={(e) => setDraft({ ...draft, addressLine1: e.target.value })} />
              <Input placeholder="Suburb (optional)" value={draft.suburb} onChange={(e) => setDraft({ ...draft, suburb: e.target.value })} />
              <Input placeholder="Contact name (optional)" value={draft.contactName} onChange={(e) => setDraft({ ...draft, contactName: e.target.value })} />
              <Input placeholder="Contact phone (optional)" value={draft.contactPhone} onChange={(e) => setDraft({ ...draft, contactPhone: e.target.value })} />
            </div>
            <Input placeholder="Notes for the courier (optional)" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
            <label className="flex items-center gap-2 text-sm text-ink-deep">
              <input
                type="checkbox"
                checked={draft.isDefault}
                onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })}
              />
              Use as my default delivery address
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void submitAddress()}
                className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
              >
                {draft.id ? "Save changes" : "Add address"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingAddress(false);
                  setDraft(EMPTY_DRAFT);
                }}
                className="rounded-lg border border-line-strong px-4 py-2 text-sm font-medium text-ink-deep hover:bg-wash"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </Card>

      <Card className="mt-4">
        <h2 className="text-lg font-semibold text-ink">Payment methods</h2>
        <p className="mt-2 text-xs text-ink-soft">{CARD_VAULTING_NOTICE}</p>
        {/* Saved cards (iteration-8 §2): Paystack authorization metadata only. */}
        <ul className="mt-3 flex flex-col gap-2" data-saved-cards={true}>
          {savedCards.length === 0 ? (
            <li className="rounded-xl border border-line bg-wash p-3 text-sm text-ink-soft">
              No saved cards yet — pay once via Paystack and your card can be saved for faster checkout.
            </li>
          ) : (
            savedCards.map((card) => (
              <li key={card.id} className="flex items-center justify-between rounded-xl border border-line bg-wash p-3">
                <div className="text-sm">
                  <span className="font-medium capitalize text-ink">{card.brand || "card"}</span>
                  <span className="ml-2 font-mono text-ink-soft-2">•••• {card.last4}</span>
                  <span className="ml-2 text-xs text-ink-mute">
                    exp {String(card.expMonth).padStart(2, "0")}/{card.expYear}
                  </span>
                  {card.isDefault ? (
                    <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700">Default</span>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  {!card.isDefault ? (
                    <Button variant="ghost" onClick={() => void setDefault(card.id)}>Set default</Button>
                  ) : null}
                  <Button variant="ghost" onClick={() => void remove(card.id)}>Remove</Button>
                </div>
              </li>
            ))
          )}
        </ul>
        <p className="mt-2 text-xs text-ink-mute">
          Card details are vaulted by Paystack, never stored by NUMO. Apple Pay / Google Pay and EFT
          are not offered at launch.
        </p>
      </Card>

      <button
        type="button"
        onClick={() => void signOutWithPushCleanup()}
        className="mt-6 rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
      >
        Sign out
      </button>
    </main>
  );
}

// makeAddressRecord is re-exported for hosts/tests that map raw rows.
export { makeAddressRecord };

/**
 * Deactivates the device's push subscription server-side before the local
 * sign-out. Best effort — sign-out always proceeds (iteration-9).
 */
async function signOutWithPushCleanup(): Promise<void> {
  await pushCleanupOnSignOut();
  signOut();
}

/**
 * Push opt-in row (iteration-9): one device-level switch inside the
 * notification preferences card. The outcome label is honest about every
 * state, including "push not configured on this deployment" (no VAPID keys).
 */
function PushEnableRow() {
  const [outcome, setOutcome] = useState<PushEnableOutcome | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="mt-4 border-t border-line pt-3" data-push-optin={true}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm text-ink-deep">Order updates (push) — on this device</p>
          <p className="text-xs text-ink-mute">One notification per status change while an order is active.</p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void enablePush()
              .then(setOutcome)
              .finally(() => setBusy(false));
          }}
          className="shrink-0 rounded-lg border border-brand px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft disabled:opacity-50"
        >
          {busy ? "Enabling…" : "Enable"}
        </button>
      </div>
      {outcome ? (
        <p className="mt-2 text-xs text-ink-soft-2" data-push-outcome={outcome.status}>
          {outcome.status === "enabled"
            ? "Push notifications are enabled for this device."
            : (outcome.message ?? `Push could not be enabled (${outcome.status}).`)}
        </p>
      ) : null}
    </div>
  );
}
