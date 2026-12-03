import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { claimOwnerPassword, getLoginStatus, login } from "@/lib/app.functions";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Owner login — Studio Desk" },
      { name: "description", content: "Owner access to clients and invoices." },
      { property: "og:title", content: "Owner login — Studio Desk" },
      { property: "og:description", content: "Owner access to clients and invoices." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: () => getLoginStatus(),
  component: Login,
});

function Login() {
  const status = Route.useLoaderData();
  const doLogin = useServerFn(login);
  const doClaim = useServerFn(claimOwnerPassword);
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6">
      <form
        className="w-full max-w-sm rounded-2xl border bg-card p-8"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setBusy(true);
          const password = String(new FormData(e.currentTarget).get("password") ?? "");
          if (status.needsSetup) {
            if (password.length < 6) {
              setBusy(false);
              setError("Use at least 6 characters.");
              return;
            }
            const res = await doClaim({ data: { password } });
            setBusy(false);
            if (res.ok) await navigate({ to: "/admin" });
            else setError("Owner password is already configured.");
            return;
          }
          const res = await doLogin({ data: { password } });
          setBusy(false);
          if (res.ok) await navigate({ to: "/admin" });
          else setError("Incorrect password");
        }}
      >
        <h1 className="font-display text-2xl font-bold">
          {status.needsSetup ? "Set owner password" : "Owner login"}
        </h1>
        {status.needsSetup && (
          <p className="mt-2 text-sm text-muted-foreground">
            Create the single owner password for this workspace. You can also set{" "}
            <code className="text-xs">ADMIN_PASSWORD</code> in Secrets anytime.
          </p>
        )}
        <Label htmlFor="password" className="mt-6 block">
          Password
        </Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={status.needsSetup ? "new-password" : "current-password"}
          minLength={status.needsSetup ? 6 : undefined}
          className="mt-1.5"
          required
        />
        {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" className="mt-6 w-full" disabled={busy}>
          {busy ? "Please wait…" : status.needsSetup ? "Set password & enter" : "Enter"}
        </Button>
      </form>
    </main>
  );
}
