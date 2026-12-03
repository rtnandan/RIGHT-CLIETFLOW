<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Owner access uses one password (ADMIN_PASSWORD) checked server-side with an encrypted session cookie (src/lib/gate.server.ts); clients never sign in. Why: only the owner and clients use the app.
- All tables are locked by RLS with no policies; every read/write goes through server functions in src/lib/app.functions.ts using the admin client. Why: no browser-side accounts exist.
- Money is stored in paise (integers). Why: avoids rounding errors and matches Razorpay.
- Invoice links (/invoice/<uuid>) are shared with clients; the unguessable id is the access key.
- Payment QR is stored as a data URL in settings.qr_data_url (max ~1 MB).
- Client intake choices and server-side validation are shared from src/lib/onboarding.ts. Why: the public form and trusted save function must accept the same fields.
