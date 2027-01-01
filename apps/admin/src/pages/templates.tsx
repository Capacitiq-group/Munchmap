/** Staff screen: publish the Canva templates restaurants see in their portal. */
import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, Field, Input } from "@numo/ui";
import { TEMPLATE_CATEGORIES, type MarketingTemplate } from "@numo/types";
import { deleteTemplateFn, listTemplatesFn, saveTemplateFn } from "../server/templates";
import { currentStaffToken, useStaffAuth } from "../lib/auth";

type Category = (typeof TEMPLATE_CATEGORIES)[number];
const EMPTY = { id: "", title: "", description: "", category: "Social media" as Category, canvaUrl: "", thumbnailUrl: "", active: true };

export function TemplatesPage() {
  const { user } = useStaffAuth();
  const [rows, setRows] = useState<MarketingTemplate[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...patch }));

  async function load() {
    const token = currentStaffToken();
    if (token) setRows(await listTemplatesFn({ data: { token } }));
  }

  useEffect(() => {
    load().catch(() => setMessage("Templates could not be loaded."));
  }, [user?.id]);

  async function run(action: (token: string) => Promise<unknown>, done: string) {
    const token = currentStaffToken();
    if (!token) return;
    setBusy(true);
    try {
      await action(token);
      setForm(EMPTY);
      setMessage(done);
      await load();
    } catch {
      setMessage("That did not work. Check that every field is filled in and both links start with https://.");
    } finally {
      setBusy(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const { id, ...fields } = form;
    void run((token) => saveTemplateFn({ data: { token, ...fields, ...(id ? { id } : {}) } }), "Template saved.");
  }

  if (!user) {
    return (
      <main className="page page-narrow">
        <p>Sign in as staff to manage templates.</p>
      </main>
    );
  }

  return (
    <main className="page admin-page">
      <h1 className="page-title text-stone-800">Marketing templates</h1>
      {message ? <p role="status" className="mt-4 text-sm font-medium text-ink">{message}</p> : null}

      <Card className="mt-6">
        <h2 className="panel-title text-stone-800">{form.id ? "Edit template" : "Add a template"}</h2>
        <form onSubmit={save} className="mt-4 grid gap-4 md:grid-cols-2">
          <Field label="Title">
            <Input required maxLength={80} value={form.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="Category">
            <select className="w-full rounded-xl border border-stone-300 bg-white px-4" value={form.category} onChange={(e) => set({ category: e.target.value as Category })}>
              {TEMPLATE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Canva template link">
            <Input required type="url" placeholder="https://" value={form.canvaUrl} onChange={(e) => set({ canvaUrl: e.target.value })} />
          </Field>
          <Field label="Thumbnail image link">
            <Input required type="url" placeholder="https://" value={form.thumbnailUrl} onChange={(e) => set({ thumbnailUrl: e.target.value })} />
          </Field>
          <Field label="Description">
            <Input required maxLength={300} value={form.description} onChange={(e) => set({ description: e.target.value })} />
          </Field>
          <label className="flex items-center gap-3 self-end py-3 text-sm">
            <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
            Visible to restaurants
          </label>
          <div className="flex gap-2 md:col-span-2">
            <Button type="submit" disabled={busy}>{form.id ? "Save changes" : "Add template"}</Button>
            {form.id ? <Button variant="secondary" onClick={() => setForm(EMPTY)}>Cancel</Button> : null}
          </div>
        </form>
      </Card>

      <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((t) => (
          <li key={t.id}>
            <Card className="flex h-full flex-col gap-3">
              <img src={t.thumbnailUrl} alt="" loading="lazy" className="aspect-[4/5] w-full rounded-xl bg-stone-100 object-contain" />
              <h2 className="panel-title text-stone-800">{t.title}</h2>
              <p className="flex-1 text-sm text-stone-500">
                {t.category}, {t.active ? "visible" : "hidden"}
              </p>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setForm({ ...t, category: t.category as Category })}>Edit</Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    // Second click confirms, so one slip cannot remove a template.
                    if (message !== `Press Delete again to remove ${t.title}.`) setMessage(`Press Delete again to remove ${t.title}.`);
                    else void run((token) => deleteTemplateFn({ data: { token, id: t.id } }), "Template deleted.");
                  }}
                >
                  Delete
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
