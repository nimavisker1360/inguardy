"use client";

import { useCallback, useEffect, useState } from "react";
import { AdminCard, ErrorState, LoadingState, StatusBadge } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";

function SettingRow({ label, value }: { label: string; value: any }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-800 py-3 last:border-0">
      <span className="text-sm text-slate-300">{label}</span>
      <span className="text-sm font-medium text-white">{value}</span>
    </div>
  );
}

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mailTestLoading, setMailTestLoading] = useState(false);
  const [mailTestResult, setMailTestResult] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/admin/settings", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Failed to load settings");
      setSettings(payload.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  async function sendMailTest() {
    setMailTestLoading(true);
    setMailTestResult(null);

    try {
      const response = await fetch("/api/admin/mail-test", {
        method: "POST",
      });
      const payload = await response.json();

      if (!response.ok || !payload.success) {
        throw new Error(payload.message || "Failed to send test email");
      }

      setMailTestResult({
        type: "success",
        message: `Accepted by Hostinger SMTP${payload.mail?.statusCode ? ` (${payload.mail.statusCode})` : ""}.`,
      });
    } catch (err) {
      setMailTestResult({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to send test email",
      });
    } finally {
      setMailTestLoading(false);
    }
  }

  if (loading) return <LoadingState label="Loading settings" />;
  if (error) return <ErrorState message={error} onRetry={() => load().catch(() => undefined)} />;

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <AdminCard>
        <h2 className="mb-3 text-sm font-semibold text-white">Readonly Configuration</h2>






        <SettingRow label="ADMIN_EMAILS configured" value={<StatusBadge value={settings.configured.adminEmails ? "YES" : "NO"} />} />

        <SettingRow label="Free plan enabled" value={<StatusBadge value={settings.freePlanEnabled ? "YES" : "NO"} />} />

      </AdminCard>
      <AdminCard>
        <h2 className="mb-3 text-sm font-semibold text-white">Warnings</h2>
        {settings.warnings.length ? (
          <div className="space-y-2">{settings.warnings.map((warning: string) => <div key={warning} className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">{warning}</div>)}</div>
        ) : (
          <p className="text-sm text-slate-400">No configuration warnings.</p>
        )}
      </AdminCard>
      <AdminCard>
        <h2 className="mb-3 text-sm font-semibold text-white">Transactional Email</h2>
        <div className="space-y-3">
          <SettingRow label="Hostinger SMTP configured" value={<StatusBadge value={settings.configured.smtp ? "YES" : "NO"} />} />
          <SettingRow label="Mail test recipient configured" value={<StatusBadge value={settings.configured.mailTestTo ? "YES" : "NO"} />} />
          <Button type="button" onClick={sendMailTest} disabled={mailTestLoading}>
            {mailTestLoading ? "Sending..." : "Send Test Email"}
          </Button>
          {mailTestResult ? (
            <div
              className={
                mailTestResult.type === "success"
                  ? "rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100"
                  : "rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-100"
              }
            >
              {mailTestResult.message}
            </div>
          ) : null}
        </div>
      </AdminCard>
    </div>
  );
}
