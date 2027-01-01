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
cuando Coach propone ejercicios o comidas concretas, o a los 20 mensajes. Después, un
corrector puntúa el plan contra los criterios de la ficha sin saber de qué versión viene.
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

## Limitaciones

- El usuario simulado y el corrector son `gpt-6-luna`, uno de los dos modelos medidos.
- El corrector es un modelo y se equivoca a veces: hay que leer una muestra de planes.
- Solo se corrige lo que dice el plan, no lo que Coach guarda en la app.
- Como en `evals/memory`, queda fuera la revisión sanitaria del texto de la respuesta y los
  reintentos automáticos de la app.
