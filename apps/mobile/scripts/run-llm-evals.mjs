const message = [
  "Las evals con LLM no forman parte de la suite determinista.",
  "La interfaz sanitaria está versionada en policy/health-safety/llm-evaluation.json",
  "y siempre produce informes con authorizing=false.",
  "Se ejecutarán desde LangSmith (alcance local/CI, sin instrumentar la app móvil)",
  "cuando GYM-77/78 implementen el juez y el dataset de la épica de observabilidad.",
  "",
  "Las evals de memoria de Coach (GYM-286) ya existen y se lanzan aparte, con",
  "proveedores reales: npm run eval:memory -- --label <nombre>. Ver evals/memory/README.md.",
].join("\n");

console.log(message);
