import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Private-site lock. While SITE_PASSWORD is set (on Netlify/Vercel), every
// page AND every /api route asks for a username + password in the browser.
// This keeps the radar private (and stops strangers using up the SocialData
// budget through /api routes) until launch.
//
// Username: anything (or SITE_USER if set). Password: SITE_PASSWORD.
// Launch day: delete SITE_PASSWORD on the host and redeploy -> site is public.
// Locally (npm run dev) there is no SITE_PASSWORD, so nothing is locked.

export function proxy(request: NextRequest) {
  const password = process.env.SITE_PASSWORD;
  if (!password) return NextResponse.next();

  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    try {
      const decoded = atob(header.slice(6));
      const sep = decoded.indexOf(":");
      const user = decoded.slice(0, sep);
      const pass = decoded.slice(sep + 1);
      const wantUser = process.env.SITE_USER;
      if (pass === password && (!wantUser || user === wantUser)) {
        return NextResponse.next();
      }
    } catch {
      // bad header -> fall through to the login prompt
    }
  }

  return new NextResponse("SMR is private for now.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="SMR", charset="UTF-8"' },
  });
}

export const config = {
  // Everything except Next's static build files and the favicon.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
