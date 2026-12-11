import { Suspense } from "react";
import { AuthForm } from "@/components/AuthForm";
export const metadata = { title: "Sign in · Stock Kini" };
export default function Page() {
  return (
    <Suspense>
      <AuthForm mode="login" />
    </Suspense>
  );
}
