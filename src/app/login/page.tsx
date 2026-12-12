import { redirect } from "next/navigation";
import { LogoMark } from "@/components/Logo";
import { getSession } from "@/lib/session";
import { LoginForm } from "./LoginForm";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getSession()) redirect("/");
  const { next } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl bg-frame p-2">
        <div className="rounded-[20px] bg-card p-8">
          <div className="mb-8 flex items-center gap-3">
            <LogoMark size={36} />
            <div>
              <h1 className="text-lg font-semibold tracking-tight">Bastion</h1>
              <p className="text-sm text-muted">Sign in to manage this server</p>
            </div>
          </div>
          <LoginForm next={typeof next === "string" ? next : undefined} />
        </div>
      </div>
    </main>
  );
}
