import type { NextRequest } from "next/server";
import { updateSessionAndAuthorize } from "@/lib/supabase/middleware";

export async function proxy(request: NextRequest) {
  return updateSessionAndAuthorize(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except Next.js static assets, image optimization, and common static files.
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
