import type { Metadata } from "next";
import { Logo, Notice } from "@/components/ui";
import { LoginForm } from "./login-form";
import { FulcrumHero } from "./fulcrum-hero";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { reason } = await searchParams;
  return (
    <main className="grid min-h-dvh md:grid-cols-[1.1fr_1fr]">
      <section className="relative isolate flex flex-col justify-between gap-12 overflow-hidden border-b border-line px-6 py-10 md:border-b-0 md:border-r md:px-14 md:py-14">
        <FulcrumHero />
        <Logo size="lg" />
        <div className="max-w-lg">
          <p className="label mb-4 text-orange">Members only</p>
          <h1 className="text-4xl md:text-6xl">Build the next generation of capitalists.</h1>
          <p className="mt-6 text-lg text-muted">Read, find the pattern, make the call.</p>
        </div>
        <p className="label hidden md:block">Private club platform · Paper trading only, no real money</p>
      </section>

      <section className="flex items-center px-6 py-12 md:px-14">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl">Sign in</h2>
          <p className="mt-2 text-muted">Use the member ID and password your club admin gave you.</p>
          {reason === "signed-out" && <div className="mt-6"><Notice tone="info">Your session ended. Sign in again.</Notice></div>}
          <LoginForm />
          <p className="mt-8 text-sm text-muted">No account? Accounts are created by club admins only.</p>
        </div>
      </section>
    </main>
  );
}
