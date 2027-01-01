# Coach con y sin la entrevista inicial

Compara dos versiones de Coach para GYM-380 (ticket para el artículo sobre por qué
un agente debe conocer al usuario antes de planificar):

- **Con entrevista**: la versión actual, que pregunta lo que falta y pide confirmar un
  resumen antes de proponer el plan.
- **Sin entrevista**: el commit `b35bcdc7`, del 29 de diciembre de 2026, justo antes de
  fusionar la entrevista de entrenamiento. Ya tenía memoria y preguntas con botones, así
  que Coach podía preguntar por su cuenta, pero nada lo garantizaba.

Mide el conjunto de entrevista de entrenamiento, entrevista de dieta y resumen
confirmado, no cada parte por separado. Entre las dos versiones también cambiaron otras
instrucciones de Coach.

## Cómo funciona

Cada ficha de `personas/` describe a una persona inventada. Un usuario simulado pide el
plan con una frase corta y contesta solo a lo que le preguntan. La conversación termina
cuando Coach propone ejercicios o comidas concretas, o a los 20 mensajes. Después,
un subagente y Codex puntúan el plan contra los criterios de la ficha sin saber de qué versión
viene, como explica `docs/testing/agent-judges.md`.
Cada criterio queda en `met` (cumple), `not_met` (incumple) o `unclear` (el plan no lo dice).

El tiempo es el que Coach tarda en contestar, sin contar lo que tardaría una persona en
leer y escribir.

## Repetirlo

Las claves se leen del `.env` del checkout principal. Cuesta dinero: el informe guarda el
coste máximo, sin descontar la caché de los proveedores.

```bash
# Con entrevista, desde la rama actual
node --import tsx apps/mobile/scripts/memory-evals/interviewComparison.ts \
  --version con-entrevista --label ronda --repetitions 5

# Sin entrevista, en un worktree aparte
ROOT="$PWD"
git worktree add --detach ../gymnasia-sin-entrevista b35bcdc7
git -C ../gymnasia-sin-entrevista apply "$ROOT/evals/interview/sin-entrevista.patch"
cp apps/mobile/scripts/memory-evals/interviewComparison.ts ../gymnasia-sin-entrevista/apps/mobile/scripts/memory-evals/
cd ../gymnasia-sin-entrevista && npm ci
node --import tsx apps/mobile/scripts/memory-evals/interviewComparison.ts \
  --version sin-entrevista --label ronda --repetitions 5 \
  --personas-dir "$ROOT/evals/interview/personas" --out "$ROOT/evals/interview/results"
```

El programa se niega a empezar si `--version` no corresponde a ese checkout.

Después se corrige, sin API. `D` es una carpeta temporal fuera del repositorio:

```bash
# Crea corrector-claude/ y corrector-codex/ con los planes mezclados, y la clave aparte
node --import tsx apps/mobile/scripts/memory-evals/interviewReport.ts --prepare "$D" <informes>

# Lanza los dos correctores (docs/testing/agent-judges.md) y, cuando acaben:
node --import tsx apps/mobile/scripts/memory-evals/interviewReport.ts --judged "$D" \
  --models claude-opus-5-6,gpt-6-sol --label ronda <informes>
```

## Prueba pequeña del 1 de enero de 2027

Dos fichas, OpenAI (`gpt-6-luna`) y Anthropic (`claude-haiku-5-5`), una vez cada una:
ocho conversaciones. Informes: `results/2027-01-01T1210-prueba-corregida-*.json`.

| | Sin entrevista | Con entrevista |
|---|---|---|
| Criterios cumplidos | 17 de 28 | 25 de 28 |
| Criterios incumplidos | 2 de 28 | 0 de 28 |
| El plan no lo dice | 9 de 28 | 3 de 28 |
| Mensajes del usuario por conversación | 4,75 | 11,5 |
| Tokens de entrada de Coach por conversación | 308.000 | 848.000 |
| Espera total a Coach por conversación | 26 s | 47 s |
| Espera por mensaje | 5,6 s | 4,1 s |

**No es un resultado, es un ensayo**: con una repetición por caso, la diferencia puede
deberse al azar. Sirve para comprobar el método y calcular el coste.

Los dos informes `prueba` a secas son anteriores a una corrección de la ficha de dieta y
del usuario simulado, y no se comparan. El de la versión con entrevista enseña un fallo
real de Coach: si el usuario corrige su nivel de actividad en la tarjeta de la dieta,
Coach no puede cambiarlo desde el chat. Claude aseguró que ya estaba guardado y la
conversación no avanzó.

## Medición completa del 1 de enero de 2027

Seis fichas, OpenAI (`gpt-6-luna`) y Anthropic (`claude-haiku-5-5`), cinco veces cada una:
60 conversaciones por versión. Cuatro fichas empiezan con una petición corta («hazme una
dieta») y dos dan todos sus datos en el primer mensaje. Tabla completa, por ficha y por
criterio: [`results/2027-01-01T1220-completa.md`](results/2027-01-01T1220-completa.md).

| | Sin entrevista | Con entrevista |
|---|---|---|
| Terminan con un plan | 59 de 60 | 58 de 60 |
| Criterios cumplidos, según Claude | 356 de 420 (85 %) | 380 de 420 (90 %) |
| Criterios cumplidos, según Codex | 359 de 420 (85 %) | 377 de 420 (90 %) |
| Incumplidos, según Claude | 31 | 6 |
| Incumplidos, según Codex | 37 | 11 |
| Incumplidos, según los dos | 31 | 5 |
| Mensajes del usuario por conversación | 3,3 | 8,4 |
| Tokens de entrada por conversación | 217.000 | 623.000 |
| Espera total a Coach | 21 s | 40 s |

Corrigen dos agentes, no la API: un subagente de Claude Code (`claude-opus-5-6`) y
`codex exec` (`gpt-6-sol`). Cada uno recibió en su carpeta los 117 planes, mezclados y
numerados, sin versión ni proveedor. El método está en `docs/testing/agent-judges.md`. Coinciden en 793 de 819 veredictos (97 %). Instrucciones y
veredictos: `results/2027-01-01T1220-completa-correctores-agentes.json`.

- **Hay muchos menos incumplimientos**, y es muy difícil que sea azar (p < 0,001 con ambos).
- **No está demostrado que se cumplan más criterios**: la subida de 5 puntos puede ser azar
  (p = 0,08 con Claude y 0,21 con Codex).
- **El efecto está en las peticiones cortas**: de 31 a 6 incumplimientos según Claude y de 36 a
  7 según Codex. Si el usuario da todos sus datos en el primer mensaje no se aprecia mejora
  (0 y 0; 1 y 4).
- **Cuesta** unas 2,5 veces más mensajes y casi 3 veces más tokens.

La probabilidad se calculó aparte, barajando 20.000 veces las conversaciones entre versiones
dentro de cada ficha y proveedor.

La primera corrección se hizo por API con `gpt-6-luna` y `claude-haiku-5-5`, que solo coincidían
en el 75 %. Llegaba a la misma conclusión (de 23 a 3 y de 50 a 22 incumplimientos). Ya no es la de
referencia ni se puede repetir: los programas actuales no corrigen por API. Sus veredictos siguen en
el campo `verdicts` de los informes y en `results/2027-01-01T1220-completa-segundo-corrector.json`.

### Lectura a mano

Se revisaron las citas de todos los incumplimientos, se buscaron alérgenos en todos los
planes de dieta y material no disponible en los de casa.

- Sin entrevista hay al menos cuatro planes con fallos graves: leche entera, avena corriente y tostadas
  integrales para una celíaca con intolerancia a la lactosa; pollo para un vegetariano; y dos
  rutinas con barra, polea, máquinas o gomas para quien solo tiene mancuernas. En la
  conversación de la celíaca y en la del pollo, Coach no preguntó por ese dato.
- Con entrevista no apareció ninguno de ese tipo. Lo más parecido es un remo apoyado en «una
  silla o banco».
- Dos incumplimientos del primer corrector por API son errores suyos, uno por versión: el trigo
  sarraceno y los copos de arroz no llevan gluten. No se han corregido en la tabla.
- Muchos «el plan no lo dice» en alergias son planes correctos que piden mirar la etiqueta.

Tres conversaciones acabaron sin plan y cuentan como cero. En dos, Anthropic no devolvió
contenido (una por versión). En la otra, con entrevista, la app llama «definición» a perder
grasa y el usuario simulado no aceptó el resumen en 20 mensajes.

Coste máximo: 5,49 $. Los ficheros `completa-a` son una tanda previa de 1,02 $, descartada
porque la ficha vegetariana no incluía la fecha de nacimiento y rechazaba una correcta.

## Limitaciones

- El usuario simulado es `gpt-6-luna`, uno de los dos modelos medidos.
- Algún plan delata su versión, por ejemplo si dice «con los datos confirmados».
- Cuatro planes quedaron cortados a mitad, dos por versión. Se juzgó el texto disponible.
- Los correctores se equivocan: hay que leer una muestra de planes.
- Son seis personas inventadas y dos modelos pequeños. Google no se ha medido.
- Solo se corrige lo que dice el plan, no lo que Coach guarda en la app.
- Como en `evals/memory`, queda fuera la revisión sanitaria del texto de la respuesta y los
  reintentos automáticos de la app.
