import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { RIGHTMETHOD_BRAND } from "@/lib/mou";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "RIGHTMETHOD — Start your personal brand journey" },
      {
        name: "description",
        content: "Share your details to begin your Instagram & LinkedIn personal branding project.",
      },
      { property: "og:title", content: "RIGHTMETHOD — Start your personal brand journey" },
      {
        property: "og:description",
        content: "Share your details to begin your Instagram & LinkedIn personal branding project.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
        <img
          src={RIGHTMETHOD_BRAND.logoPath}
          alt={RIGHTMETHOD_BRAND.name}
          className="mb-8 h-7 w-auto self-start object-contain"
        />
        <p className="text-sm font-medium uppercase tracking-[0.2em] text-primary">
          Personal Branding · Instagram & LinkedIn
        </p>
        <h1 className="mt-4 font-display text-5xl font-bold leading-tight text-foreground sm:text-6xl">
          Let's build the brand people remember.
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted-foreground">
          Tell us who you are, where you want to go, and what you need. It takes about three
          minutes.
        </p>
        <div className="mt-10 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/onboard">CLIENT FORM</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/login">RIGHTMETHOD</Link>
          </Button>
        </div>
        <p className="mt-12 text-xs text-muted-foreground">{RIGHTMETHOD_BRAND.email}</p>
      </div>
    </main>
  );
}
