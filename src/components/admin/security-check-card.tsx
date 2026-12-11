"use client";

import { useState, useTransition } from "react";
import { Loader2, Play, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { runDatabaseSecurityCheck } from "@/app/admin/actions";
import { Card } from "@/components/ui/display";
import { Button } from "@/components/ui/button";
import type { DoctorReport } from "@/lib/db/doctor";

export function SecurityCheckCard() {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [pending, start] = useTransition();

  function handleRun() {
    start(async () => {
      const res = await runDatabaseSecurityCheck();
      if (res.ok) {
        setReport(res.data);
      } else {
        toast.error(res.error);
      }
    });
  }

  const iconTone = !report
    ? "bg-surface-2 text-ink-2"
    : report.ok
      ? "bg-success-soft text-success"
      : "bg-danger-soft text-danger";

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`inline-flex size-10 shrink-0 items-center justify-center rounded-xl ${iconTone}`}>
            {report && !report.ok ? <ShieldAlert className="size-5" aria-hidden /> : <ShieldCheck className="size-5" aria-hidden />}
          </span>
          <div>
            <p className="text-sm font-semibold text-ink">
              {!report
                ? "Database security check"
                : report.ok
                  ? "Database security: Protected"
                  : `Database security: ${report.findings.length} issue${report.findings.length === 1 ? "" : "s"}`}
            </p>
            <p className="text-xs text-muted">
              {!report
                ? "Runs 100+ catalog checks (RLS, triggers, privileges) on demand."
                : report.ok
                  ? `All ${report.checks} catalog checks passed (RLS, triggers, privileges · cached 5m)`
                  : report.findings.slice(0, 3).join("; ")}
            </p>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={handleRun} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Play />}
          {pending ? "Checking…" : report ? "Re-run security check" : "Run security check"}
        </Button>
      </div>
    </Card>
  );
}
