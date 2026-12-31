/**
 * Account (iteration 3 §10): profile fields, saved addresses (localStorage,
 * documented), display-only payment methods note, preferences, referral code.
 */
import { useEffect, useState } from "react";
import { Card, Field, Input } from "@munchmap/ui";
import { useCustomerAuth, signOut } from "../lib/auth";
import { getPb } from "../lib/pocketbase";

export interface SavedAddress {
  id: string;
  label: string;
  addressLine1: string;
  city: string;
}

const ADDRESSES_KEY = "munchmap-addresses";

function loadAddresses(): SavedAddress[] {
  try {
    const raw = window.localStorage.getItem(ADDRESSES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === "object")
      .map((a, i) => ({
        id: typeof a.id === "string" ? a.id : `addr-${i}`,
        label: typeof a.label === "string" ? a.label : "Address",
        addressLine1: typeof a.addressLine1 === "string" ? a.addressLine1 : "",
        city: typeof a.city === "string" ? a.city : "",
      }))
      .filter((a) => a.addressLine1);
  } catch {
    return [];
  }
}

function saveAddresses(list: SavedAddress[]): void {
  if (list.length === 0) window.localStorage.removeItem(ADDRESSES_KEY);
  else window.localStorage.setItem(ADDRESSES_KEY, JSON.stringify(list));
}

export function AccountPage() {
  const { user } = useCustomerAuth();
  const [name, setName] = useState("");
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [referralCode, setReferralCode] = useState("");
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [newAddress, setNewAddress] = useState({ label: "", addressLine1: "", city: "" });

  useEffect(() => {
    if (!user) return;
    setName(user.name);
    const pb = getPb();
    pb.collection("users")
      .getOne(user.id)
      .then((record: Record<string, unknown>) => {
        setMarketingOptIn(record.marketing_opt_in === true);
        setReferralCode(String(record.referral_code ?? ""));
        setName(String(record.name ?? ""));
      })
      .catch(() => undefined);
    setAddresses(loadAddresses());
  }, [user?.id]);

  if (!user) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Card className="text-center">
          <h1 className="text-xl font-semibold text-stone-800">Account</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm text-stone-500">Sign in to manage your profile, addresses and preferences.</p>
          <a href="/sign-in" className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark">
            Sign in
          </a>
        </Card>
      </main>
    );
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

  function addAddress() {
    if (!newAddress.addressLine1.trim()) return;
    const next: SavedAddress[] = [
      ...addresses,
      {
        id: `addr-${Date.now()}`,
        label: newAddress.label.trim() || "Address",
        addressLine1: newAddress.addressLine1.trim(),
        city: newAddress.city.trim(),
      },
    ];
    setAddresses(next);
    saveAddresses(next);
    setNewAddress({ label: "", addressLine1: "", city: "" });
  }

  function removeAddress(id: string) {
    const next = addresses.filter((a) => a.id !== id);
    setAddresses(next);
    saveAddresses(next);
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold text-stone-800">Account</h1>
      <p className="mt-1 text-sm text-stone-500">{user.email}</p>

      <Card className="mt-6">
        <h2 className="text-lg font-semibold text-stone-800">Profile</h2>
        <div className="mt-3 flex flex-col gap-3">
          <Field label="Name">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-stone-700">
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
          {profileMessage ? <p className="text-sm text-stone-600">{profileMessage}</p> : null}
        </div>
      </Card>

      <Card className="mt-4">
        <h2 className="text-lg font-semibold text-stone-800">Referral code</h2>
        <p className="mt-2 font-mono text-xl font-bold text-brand">{referralCode || "—"}</p>
        <p className="mt-1 text-xs text-stone-500">
          Friends who register with this code get matched to you when they place qualifying orders.
        </p>
      </Card>

      <Card className="mt-4">
        <h2 className="text-lg font-semibold text-stone-800">Saved addresses</h2>
        <p className="mt-1 text-xs text-stone-400">
          Stored in this browser's localStorage (documented trade-off — no server-side address book
          at launch).
        </p>
        <div className="mt-3 flex flex-col gap-2">
          {addresses.length === 0 ? <p className="text-sm text-stone-500">No saved addresses yet.</p> : null}
          {addresses.map((a) => (
            <div key={a.id} className="flex items-center justify-between rounded-lg border border-stone-200 px-3 py-2 text-sm">
              <div>
                <p className="font-medium text-stone-800">{a.label}</p>
                <p className="text-stone-500">
                  {a.addressLine1}, {a.city}
                </p>
              </div>
              <button type="button" onClick={() => removeAddress(a.id)} className="text-stone-400 hover:text-red-600">
                Remove
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Input placeholder="Label (Home, Work…)" value={newAddress.label} onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })} />
          <Input placeholder="Address line 1" value={newAddress.addressLine1} onChange={(e) => setNewAddress({ ...newAddress, addressLine1: e.target.value })} />
          <Input placeholder="City" value={newAddress.city} onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })} />
        </div>
        <button type="button" onClick={addAddress} className="mt-2 rounded-lg border border-brand px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft">
          Add address
        </button>
      </Card>

      <Card className="mt-4">
        <h2 className="text-lg font-semibold text-stone-800">Payment methods</h2>
        <p className="mt-2 text-sm text-stone-600">Card — via Paystack.</p>
        <p className="mt-1 text-xs text-stone-400">
          Card details are stored by Paystack, never by MunchMap. Apple Pay / Google Pay and EFT
          are not offered at launch.
        </p>
      </Card>

      <button
        type="button"
        onClick={() => signOut()}
        className="mt-6 rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
      >
        Sign out
      </button>
    </main>
  );
}
