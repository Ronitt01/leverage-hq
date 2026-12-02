import { ButtonLink, Logo } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-6 md:px-14">
      <Logo />
      <p className="num text-7xl font-bold text-orange">404</p>
      <h1 className="text-3xl">That page isn’t here.</h1>
      <p className="max-w-md text-muted">It may have moved, or you may not have access to it.</p>
      <ButtonLink href="/">Back to the dashboard</ButtonLink>
    </main>
  );
}
