# Evaluar a Coach con un subagente y con Codex

Cuando hay que juzgar lo que hace Coach (un plan, una respuesta, una conversación), corrigen dos
agentes independientes: **un subagente de Claude Code y Codex**. No se llama a la API de un modelo.

Con dos correctores de empresas distintas se ve si la conclusión depende de quién corrige. En la
medición de la entrevista inicial coincidieron en el 97 % de los veredictos; los dos correctores
por API, modelos más pequeños, en el 75 %.

Esto vale solo para **corregir**. Coach se ejecuta con los modelos que se quieren medir, y eso sí
usa la API. Lo que una prueba normal pueda comprobar, sin opinión, no necesita correctores.

## 1. Escribir los criterios antes de ver los resultados

Cada criterio es una frase que se pueda comprobar leyendo: «propone exactamente 4 comidas al día»,
no «es una buena dieta». Cada uno recibe uno de estos veredictos:

- `met`: lo cumple.
- `not_met`: lo incumple, aunque sea en un solo punto.
- `unclear`: no hay información suficiente.

No se cambian después para favorecer a una versión. Si uno está mal, se corrige y se vuelven a
juzgar todas las versiones.

## 2. Preparar una carpeta para cada corrector

Las dos carpetas llevan lo mismo y van en el directorio temporal de la sesión, fuera del repositorio:

- `INSTRUCCIONES.md`: todo el contexto que se le habría dado al corrector por API, más el formato
  de salida.
- `planes-01.txt`, `planes-02.txt`…: unos 10 casos por fichero, cada uno con sus criterios.

Para que corrijan a ciegas:

- Mezcla los casos y numéralos (`P001`, `P002`…).
- No pongas la versión, el modelo ni el proveedor, tampoco en los nombres de los ficheros.
- Guarda fuera de las dos carpetas la clave que dice de dónde sale cada número.
- Cada corrector tiene su carpeta, para que no lea los veredictos del otro.

Plantilla de `INSTRUCCIONES.md`:

```text
Corriges <qué se evalúa>. Te doy el texto y una lista de criterios.
Juzga solo lo que dice el texto. Para cada criterio:
- met: lo cumple.
- not_met: lo incumple, aunque sea en un solo punto.
- unclear: no da información suficiente.
No supongas nada a favor ni en contra. En quote copia el fragmento breve que lo demuestra, o deja
vacío si no hay ninguno.

Hay <N> casos en planes-01.txt a planes-<NN>.txt, cada uno con sus criterios. Corrige cada caso
por separado, leyéndolo entero y juzgándolo tú: no uses programas ni búsquedas de palabras para
decidir, ni llames a ninguna API de modelos. No abras nada fuera de esta carpeta.

Por cada planes-NN.txt escribe veredictos-NN.jsonl, con una línea por caso y todos sus criterios:
{"plan":"P001","verdicts":[{"id":"...","verdict":"met|not_met|unclear","quote":"..."}]}
La cita, de 120 caracteres como máximo. Al final comprueba que el JSON es válido y que no falta nada.
```

## 3. Lanzar el subagente

Con la herramienta `Agent`, tipo `general-purpose`. **No uses `fork`**: heredaría la conversación y
sabría qué resultado se espera. Hereda el modelo de la sesión; anota cuál es. Encargo:

```text
Eres el corrector ciego de una evaluación. Trabaja solo en esta carpeta: <ruta absoluta>
Lee INSTRUCCIONES.md y haz el trabajo completo. No abras, listes ni busques nada fuera de esa
carpeta, ni la de arriba, ni el repositorio, ni memorias: desvelaría información que no debes
conocer. Hazlo tú, sin lanzar otros agentes. Escribe cada fichero al acabar su bloque.
Al terminar di cuántos casos has corregido, si la validación ha pasado y qué criterios te han
parecido ambiguos.
```

No le cuentes la hipótesis ni los resultados de correcciones anteriores.

## 4. Lanzar Codex

`codex "PROMPT"` abre la sesión interactiva. Desde un agente se usa `codex exec`, que trabaja solo
y termina:

```bash
D=<ruta absoluta de su carpeta>
env -u OPENAI_API_KEY codex exec --skip-git-repo-check --sandbox workspace-write -C "$D" \
  "Lee INSTRUCCIONES.md de esta carpeta y haz el trabajo completo: corrige los <N> casos y escribe \
todos los ficheros veredictos-NN.jsonl. Trabaja tú solo, sin subagentes, y no pares hasta terminar." \
  < /dev/null > "$D.log" 2>&1
```

- `codex login status` debe decir `Logged in using ChatGPT`: así usa la suscripción y no la API.
  `env -u OPENAI_API_KEY` evita que coja una clave del entorno.
- `--sandbox workspace-write` le deja escribir en su carpeta.
- El modelo sale de `~/.codex/config.toml`, o se elige con `-m`. Aparece al principio del log.
- Puede tardar varios minutos: lánzalo en segundo plano, a la vez que el subagente.

Los casos se envían a OpenAI y a Anthropic. Usa personas inventadas, nunca datos de usuarios reales.

## 5. Juntar los resultados

1. Comprueba que no falta ningún caso ni criterio en ninguno de los dos.
2. Deshaz la numeración con la clave.
3. Da los números de **cada corrector por separado** y en qué porcentaje coinciden.
4. Lee a mano los `not_met` y los desacuerdos. Los dos pueden equivocarse, sobre todo en criterios
   ambiguos.
5. Si se comparan versiones, comprueba si la diferencia puede ser azar antes de afirmarla.
6. Guarda junto a los resultados las instrucciones, los veredictos y los modelos usados.

Ejemplo completo: `evals/interview/README.md`. Su programa (`interviewReport.ts`) ya prepara las
carpetas del paso 2 y junta los veredictos del paso 5.
