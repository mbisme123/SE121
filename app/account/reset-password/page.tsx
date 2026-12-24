import type { Metadata } from "next";
import { ResetPasswordForm } from "../../../components/ResetPasswordForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Đặt lại mật khẩu — FORME",
  referrer: "no-referrer",
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const rawToken = Array.isArray(params.token) ? (params.token[0] ?? "") : (params.token ?? "");
  return <ResetPasswordForm initialToken={rawToken} />;
}
