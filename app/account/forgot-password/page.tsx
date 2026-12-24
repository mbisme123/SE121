import type { Metadata } from "next";
import { ForgotPasswordForm } from "../../../components/ForgotPasswordForm";

export const metadata: Metadata = {
  title: "Quên mật khẩu — FORME",
  referrer: "no-referrer",
};

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
