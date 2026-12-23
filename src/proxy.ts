import { NextResponse, type NextRequest } from "next/server";
import { isDevelopment } from "@/env";
import { contentSecurityPolicy } from "@/security";

/** Only sets the content security policy. Access is decided by the guard in @/auth, not here. */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy({ nonce, isDevelopment });
  const headers = new Headers(request.headers);
  // Next reads the nonce from here and puts it on its own scripts.
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

// next.config.ts sets the policies of the static files left out here.
export const config = { matcher: "/((?!_next/static|_next/image|runner/).*)" };
