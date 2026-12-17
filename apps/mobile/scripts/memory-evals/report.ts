/**
 * Informe de una ronda de evals de memoria (GYM-286).
 *
 * Un JSON versionado con todo lo necesario para comparar dos rondas: qué
 * instrucciones, qué modelo, qué configuración y qué pasó en cada ejecución.
 * Al lado, un resumen en Markdown para leerlo sin abrir el JSON.
 */
import type { CaseCategory, EvalCase } from "./caseFormat";
import { CASE_FORMAT_VERSION } from "./caseFormat";
import type { MemoryConfiguration } from "./configurations";
import type { EvalProvider, RunCaseResult } from "./coachRunner";
import type { CaseGrade } from "./grader";

export const REPORT_FORMAT_VERSION = 1;

export const REPORT_LIMITATIONS = [
  "Las tools pasan por el filtro sanitario de la app, pero no participan la revisión del texto de la respuesta ni el evaluador remoto opcional. Alguna respuesta puede diferir en la app real.",
  "En `current`, el tipo y las fechas de cada dato del caso llegan a Coach desde la versión con tipos (GYM-269, ticket para distinguir en la memoria los hechos puntuales de los rasgos estables). En los informes anteriores al 15 de diciembre de 2026 no llegaban, y los datos superados no se cargaban.",
  "Coach solo ve las conversaciones previas de los casos si las busca, desde el 17 de diciembre de 2026 (GYM-287, ticket para que busque en conversaciones anteriores). En los informes anteriores no podía leerlas.",
  "Cada ejecución es un único intento, sin los reintentos automáticos que hace la app ante un error del proveedor.",
];

export type ReportRun = {
  provider: EvalProvider;
  model: string;
  configuration: MemoryConfiguration;
  promptVersion: string;
  caseId: string;
  category: CaseCategory;
  repetition: number;
  grade: Omit<CaseGrade, "caseId">;
  transcript: RunCaseResult;
};

export type GroupSummary = {
  provider: EvalProvider;
  model: string;
  configuration: MemoryConfiguration;
  /** `all` agrupa todas las categorías. */
  category: CaseCategory | "all";
  runs: number;
  passed: number;
  passRate: number;
  meanScore: number;
  errors: number;
  meanProviderCalls: number;
  meanInputTokens: number | null;
  meanOutputTokens: number | null;
};

export type CaseStability = {
  provider: EvalProvider;
  configuration: MemoryConfiguration;
  caseId: string;
  passed: number;
  of: number;
};

export type EvalReport = {
  formatVersion: typeof REPORT_FORMAT_VERSION;
  caseFormatVersion: typeof CASE_FORMAT_VERSION;
  createdAt: string;
  label: string;
  git: { commit: string; dirty: boolean };
  repetitions: number;
  cases: string[];
  limitations: string[];
  summary: GroupSummary[];
  stability: CaseStability[];
  runs: ReportRun[];
};

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function meanOrNull(values: Array<number | null>): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0 ? null : mean(known);
}

function round(value: number, decimals = 3): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function summarize(runs: ReportRun[], category: CaseCategory | "all"): GroupSummary {
  const first = runs[0];
  const passed = runs.filter((run) => run.grade.passed).length;
  const tokensIn = meanOrNull(runs.map((run) => run.transcript.usage.inputTokens));
  const tokensOut = meanOrNull(runs.map((run) => run.transcript.usage.outputTokens));
  return {
    provider: first.provider,
    model: first.model,
    configuration: first.configuration,
    category,
    runs: runs.length,
    passed,
    passRate: round(passed / runs.length),
    meanScore: round(mean(runs.map((run) => run.grade.score))),
    errors: runs.filter((run) => run.transcript.outcome !== "answered").length,
    meanProviderCalls: round(mean(runs.map((run) => run.transcript.usage.providerCalls)), 2),
    meanInputTokens: tokensIn === null ? null : Math.round(tokensIn),
    meanOutputTokens: tokensOut === null ? null : Math.round(tokensOut),
  };
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    groups.set(name, [...(groups.get(name) ?? []), item]);
  }
  return groups;
}

export function buildReport(input: {
  createdAt: string;
  label: string;
  git: { commit: string; dirty: boolean };
  repetitions: number;
  cases: EvalCase[];
  runs: ReportRun[];
}): EvalReport {
  const summary: GroupSummary[] = [];
  for (const group of groupBy(input.runs, (run) => `${run.provider}|${run.configuration}`).values()) {
    summary.push(summarize(group, "all"));
    for (const [category, byCategory] of groupBy(group, (run) => run.category)) {
      summary.push(summarize(byCategory, category as CaseCategory));
    }
  }
  const stability: CaseStability[] = [];
  for (const group of groupBy(input.runs, (run) => `${run.provider}|${run.configuration}|${run.caseId}`).values()) {
    stability.push({
      provider: group[0].provider,
      configuration: group[0].configuration,
      caseId: group[0].caseId,
      passed: group.filter((run) => run.grade.passed).length,
      of: group.length,
    });
  }
  return {
    formatVersion: REPORT_FORMAT_VERSION,
    caseFormatVersion: CASE_FORMAT_VERSION,
    createdAt: input.createdAt,
    label: input.label,
    git: input.git,
    repetitions: input.repetitions,
    cases: input.cases.map((evalCase) => evalCase.id),
    limitations: REPORT_LIMITATIONS,
    summary,
    stability,
    runs: input.runs,
  };
}

function percent(value: number): string {
  return `${Math.round(value * 100)} %`;
}

function cell(value: number | null): string {
  return value === null ? "—" : value.toLocaleString("es-ES");
}

/** Resumen legible del informe. Nada de lo que contiene sale de fuera de los casos. */
export function renderReportMarkdown(report: EvalReport): string {
  const lines: string[] = [];
  const models = [...new Map(report.summary.map((row) => [row.provider, row.model])).entries()];
  const prompts = [...new Map(report.runs.map((run) => [run.configuration, run.promptVersion])).entries()];
  lines.push(`# Evals de memoria — ${report.label}`, "");
  lines.push(`- Fecha: ${report.createdAt}`);
  lines.push(`- Commit: \`${report.git.commit.slice(0, 12)}\`${report.git.dirty ? " (con cambios sin commitear)" : ""}`);
  lines.push(`- Modelos: ${models.map(([provider, model]) => `${provider} \`${model}\``).join(", ")}`);
  lines.push(`- Instrucciones: ${prompts.map(([configuration, version]) => `${configuration} \`${version.slice(0, 19)}\``).join(", ")}`);
  lines.push(`- ${report.cases.length} casos × ${report.repetitions} repeticiones`, "");

  lines.push("## Resultado global", "");
  lines.push("| Proveedor | Configuración | Aprobados | Nota media | Errores | Llamadas/caso | Tokens entrada/caso | Tokens salida/caso |");
  lines.push("|---|---|---|---|---|---|---|---|");
  for (const row of report.summary.filter((item) => item.category === "all")) {
    lines.push(`| ${row.provider} | ${row.configuration} | ${row.passed}/${row.runs} (${percent(row.passRate)}) | ${percent(row.meanScore)} | ${row.errors} | ${cell(row.meanProviderCalls)} | ${cell(row.meanInputTokens)} | ${cell(row.meanOutputTokens)} |`);
  }

  lines.push("", "## Por categoría", "");
  lines.push("| Proveedor | Configuración | Categoría | Aprobados | Nota media |");
  lines.push("|---|---|---|---|---|");
  for (const row of report.summary.filter((item) => item.category !== "all")) {
    lines.push(`| ${row.provider} | ${row.configuration} | ${row.category} | ${row.passed}/${row.runs} | ${percent(row.meanScore)} |`);
  }

  const unstable = report.stability.filter((row) => row.passed > 0 && row.passed < row.of);
  lines.push("", "## Variación entre repeticiones", "");
  if (unstable.length === 0) {
    lines.push("Todos los casos dieron el mismo resultado en todas sus repeticiones.");
  } else {
    lines.push("Casos que unas veces aprueban y otras no:", "");
    lines.push("| Proveedor | Configuración | Caso | Aprobados |");
    lines.push("|---|---|---|---|");
    for (const row of unstable) {
      lines.push(`| ${row.provider} | ${row.configuration} | ${row.caseId} | ${row.passed}/${row.of} |`);
    }
  }

  lines.push("", "## Limitaciones", "");
  for (const limitation of report.limitations) lines.push(`- ${limitation}`);
  lines.push("");
  return lines.join("\n");
}
