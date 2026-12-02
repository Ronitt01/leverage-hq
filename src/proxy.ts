import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Refreshes the Supabase session cookie and sends signed-out visitors to /login.
// This is an optimistic check only; pages and actions re-check the member (see lib/auth.ts).
export async function proxy(request: NextRequest) {
  // a fresh deploy before the Supabase env vars are set would otherwise 500 on every page
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return new NextResponse("Leverage HQ is deployed but not connected to its database yet. Add the Supabase environment variables in Vercel, then redeploy.", { status: 503 });
  }
  let response = NextResponse.next({ request });
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const path = request.nextUrl.pathname;
  // requireMe() sends deactivated/deleted members here; their token may still verify, so drop it or /login ↔ / loops
  if (path === "/login" && request.nextUrl.searchParams.get("reason") === "signed-out") {
    await supabase.auth.signOut({ scope: "local" });
    return response;
  }
  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims;
  const isPublic = path === "/login" || path.startsWith("/api/alpaca/callback");

  if (!signedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  if (signedIn && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)"],
};
