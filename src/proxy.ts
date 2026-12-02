import { NextResponse, type NextRequest } from "next/server";

/**
 * Vérification rapide (optimiste) : sans cookie de session, on renvoie vers la connexion.
 * La vraie vérification (session en base, rôle) est faite dans chaque page et action
 * via requireStaff() / requireStudent().
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/admin") && !pathname.startsWith("/admin/login")) {
    if (!req.cookies.get("ac_staff")) return NextResponse.redirect(new URL("/admin/login", req.url));
  }
  if (pathname.startsWith("/app") && !pathname.startsWith("/app/login")) {
    if (!req.cookies.get("ac_student")) {
      const url = new URL("/app/login", req.url);
      url.searchParams.set("next", pathname + req.nextUrl.search);
      return NextResponse.redirect(url);
    }
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/app/:path*"],
};
