import { NextResponse, type NextRequest } from "next/server";
import QRCode from "qrcode";
import { guard, jsonError } from "@/lib/api";
import { generateTotpSecret, otpauthUrl } from "@/lib/totp";
import { setPendingTotp } from "@/lib/users";

// Starts 2FA setup. Nothing changes for sign-in until the user confirms a code from their app.
export async function POST(request: NextRequest) {
  const g = guard(request, "panel:view");
  if (g instanceof NextResponse) return g;
  if (g.session.user.totpEnabled) return jsonError("2FA is already on", 409);

  const secret = generateTotpSecret();
  setPendingTotp(g.session.user.id, secret);
  const url = otpauthUrl("Bastion", g.session.user.username, secret);
  const qrSvg = await QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return NextResponse.json({ secret, qrSvg });
}
