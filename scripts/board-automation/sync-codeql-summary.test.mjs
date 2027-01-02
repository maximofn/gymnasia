import assert from "node:assert/strict";
import test from "node:test";
import { hasMeaningfulDiff, summarizeCodeqlAlerts } from "./sync-codeql-summary.mjs";

test("agrupa alertas abiertas por severidad y herramienta sin exponer detalles privados", () => {
  const alerts = [
    {
      number: 1,
      state: "open",
      tool: { name: "CodeQL" },
      rule: {
        id: "js/sql-injection",
        severity: "error",
        security_severity_level: "high",
        description: "Secreto interno en apps/mobile/foo.ts",
      },
      most_recent_instance: {
        location: { path: "apps/mobile/secret.ts", start_line: 42 },
        message: { text: "No publicar nunca esto" },
      },
    },
    {
      number: 2,
      state: "open",
      tool: { name: "CodeQL" },
      rule: { severity: "warning", security_severity_level: "medium" },
    },
    {
      number: 3,
      state: "open",
      tool: { name: "CodeQL" },
      rule: { severity: "warning" },
    },
    {
      number: 4,
      state: "dismissed",
      tool: { name: "CodeQL" },
      rule: { security_severity_level: "critical" },
    },
  ];

  const summary = summarizeCodeqlAlerts(alerts, {
    repo: "maximofn/gymnasia",
    updatedAt: "2027-01-01T22:00:00Z",
  });

  assert.equal(summary.schemaVersion, 1);
  assert.equal(summary.status, "ok");
  assert.equal(summary.totalOpen, 3);
  assert.equal(summary.bySeverity.critical, 0);
  assert.equal(summary.bySeverity.high, 1);
  assert.equal(summary.bySeverity.medium, 1);
  assert.equal(summary.bySeverity.warning, 1);
  assert.deepEqual(summary.byTool, [{ name: "CodeQL", count: 3 }]);
  assert.equal(summary.alertsUrl, "https://github.com/maximofn/gymnasia/security/code-scanning");

  const serialized = JSON.stringify(summary);
  assert.doesNotMatch(serialized, /sql-injection|secret\.ts|No publicar|apps\/mobile/);
});

test("hasMeaningfulDiff ignora updatedAt y detecta cambios reales de recuentos", () => {
  const a = summarizeCodeqlAlerts([], { updatedAt: "2027-01-01T10:00:00Z" });
  const b = summarizeCodeqlAlerts([], { updatedAt: "2027-01-01T16:00:00Z" });
  assert.equal(hasMeaningfulDiff(a, b), false);

  const c = summarizeCodeqlAlerts(
    [{ state: "open", tool: { name: "CodeQL" }, rule: { security_severity_level: "medium" } }],
    { updatedAt: "2027-01-01T16:00:00Z" },
  );
  assert.equal(hasMeaningfulDiff(a, c), true);
});
