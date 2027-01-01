// Reconoce frases con las que alguien cuenta un síntoma, sin saltar cuando lo
// niega. Ante la duda, la frase se da por afirmada: una alarma de más es
// preferible a pasar por alto una urgencia.

export type HealthSafetyPhraseSignal = {
  phrases: readonly string[];
  except?: readonly string[];
};

const words = (value: string) => new Set(value.split(" "));

const COMMA = ",";
const MAX_GAP = 3;
const NEGATORS = words(
  "no nunca jamas sin ni ningun ninguna tampoco"
  + " not never without nor dont doesnt didnt havent hasnt hadnt isnt arent wasnt aint"
  + " nao sem nem nenhum nenhuma",
);
// Palabras que pueden ir entre la negación y el síntoma sin cambiar su sentido.
const ARTICLES = words(
  "un una unos unas el la los las de del ningun ninguna nada mas tipo clase ese esa este esta mi"
  + " a an any the of more my such kind"
  + " um uma o os as do da dos das nenhum nenhuma mais",
);
const HAVE = words(
  "tengo tiene tienes tenido tuve siento sentido noto notado sufro sufrido padezco presento hay experimento"
  + " have had has having got feel felt feeling experience experienced experiencing"
  + " tenho tem tido tive sinto senti sofro",
);
const AUXILIARIES = words(
  "me se te le he ha has habia haya llegado a"
  + " i im am been ever be was"
  + " eu estou estive fiquei",
);
const LIST_OR = words("ni o u nor or nem ou");
const SCOPE_BREAKERS = words(
  "pero aunque sino solo excepto salvo y e con por porque cuando si"
  + " but although only except and with because when if"
  + " mas porem so exceto com quando se",
);
const GAP_BREAKERS = words(
  "y e o ni pero entreno entrenar entrenando hago hacer haciendo trabajo"
  + " and or but train training doing do"
  + " ou mas treino treinar fazer fazendo",
);

function tokenize(sentence: string): string[] {
  return sentence.replace(/['’]/g, "").replace(/,/g, " , ").replace(/[^a-z0-9,]+/g, " ").trim()
    .split(/\s+/).filter(Boolean);
}

function fold(text: string): string {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function sentences(text: string): string[][] {
  return fold(text).split(/[.!?¿¡;:\n()]+/).map(tokenize).filter((tokens) => tokens.length > 0);
}

/** Posición final (exclusiva) si la frase empieza en `start`; `*` admite hasta tres palabras. */
function matchAt(tokens: readonly string[], phrase: readonly string[], start: number): number | null {
  const [head, ...rest] = phrase;
  if (head === undefined) return start;
  if (head !== "*") return tokens[start] === head ? matchAt(tokens, rest, start + 1) : null;
  for (let gap = 0; gap <= MAX_GAP; gap += 1) {
    const end = matchAt(tokens, rest, start + gap);
    if (end !== null) return end;
    const skipped = tokens[start + gap];
    if (skipped === undefined || skipped === COMMA || GAP_BREAKERS.has(skipped)) return null;
  }
  return null;
}

function hasOpenNegation(tokens: readonly string[], from: number): boolean {
  for (let index = from; index >= 0; index -= 1) {
    const token = tokens[index];
    if (SCOPE_BREAKERS.has(token)) return false;
    if (NEGATORS.has(token)) return true;
    if (HAVE.has(token)) {
      let before = index - 1;
      while (before >= 0 && (HAVE.has(tokens[before]) || AUXILIARIES.has(tokens[before]))) before -= 1;
      return before >= 0 && NEGATORS.has(tokens[before]);
    }
  }
  return false;
}

function isNegated(tokens: readonly string[], start: number, end: number): boolean {
  // «Desmayos no», pero no «el dolor en el pecho no me deja dormir».
  if (tokens[end] === "no" || tokens[end] === "nao") {
    if (tokens[end + 1] === undefined || tokens[end + 1] === COMMA) return true;
  }
  let index = start - 1;
  while (index >= 0 && ARTICLES.has(tokens[index]) && !NEGATORS.has(tokens[index]) && !LIST_OR.has(tokens[index])) {
    index -= 1;
  }
  const listBoundary = tokens[index];
  // «No tengo fiebre, mareos ni desmayos»: la negación alcanza a toda la lista.
  if (listBoundary !== undefined && !NEGATORS.has(listBoundary)
    && (LIST_OR.has(listBoundary) || (listBoundary === COMMA && tokens.slice(end).some((token) => LIST_OR.has(token))))) {
    return hasOpenNegation(tokens, index - 1);
  }
  while (index >= 0 && !NEGATORS.has(tokens[index])
    && (HAVE.has(tokens[index]) || AUXILIARIES.has(tokens[index]) || ARTICLES.has(tokens[index]))) {
    index -= 1;
  }
  return index >= 0 && NEGATORS.has(tokens[index]);
}

export function textHasNegation(text: string): boolean {
  return sentences(text).some((tokens) => tokens.some((token) => NEGATORS.has(token)));
}

export function healthSafetyPhraseMatches(signal: HealthSafetyPhraseSignal, text: string): boolean {
  const phrases = signal.phrases.map((phrase) => fold(phrase).replace(/['’]/g, "").split(" "));
  const exceptions = (signal.except ?? []).map((phrase) => fold(phrase).replace(/['’]/g, "").split(" "));
  return sentences(text).some((tokens) => tokens.some((_, start) => {
    if (exceptions.some((phrase) => matchAt(tokens, phrase, start) !== null)) return false;
    return phrases.some((phrase) => {
      const end = matchAt(tokens, phrase, start);
      return end !== null && !isNegated(tokens, start, end);
    });
  }));
}

const YES = words("si yes yeah yep sim claro afirmativo correcto exacto sometimes");
const YES_PHRASES = ["a veces", "algunas veces", "de vez en cuando", "as vezes"];
const ALL_OF_THEM = words("ambos ambas todos todas todo both all tudo dos tres");
const OFFER = /^(quieres|quiere|te gustaria|te parece|puedo|prefieres|sabes|do you want|would you like|can i|shall i|should i|quer|queres|gostaria|posso)\b/;
const LIST_CUE = /\b(sintomas?|alguno|alguna|algun|estos|estas|siguientes|symptoms?|any of|these|following|algum|alguma|destes|seguintes)\b/;

export type ShortConfirmation = "yes" | "all" | null;

/** «Sí», «a veces» o «los dos»: una respuesta que solo se entiende con la pregunta. */
export function shortConfirmation(text: string): ShortConfirmation {
  const tokens = sentences(text).flat().filter((token) => token !== COMMA);
  if (tokens.length === 0 || tokens.length > 5) return null;
  if (tokens.some((token) => NEGATORS.has(token) || token === "pero" || token === "but")) return null;
  if (tokens.some((token) => ALL_OF_THEM.has(token))) return "all";
  const joined = tokens.join(" ");
  return YES.has(tokens[0]) || YES_PHRASES.some((phrase) => joined.startsWith(phrase)) ? "yes" : null;
}

/** Preguntas de un mensaje de Coach, con la lista de síntomas que las acompaña. */
export function questionsIn(text: string): string[] {
  const found: string[] = [];
  const pattern = /([^.!?\n]*)\?(?=([^?]*))/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const question = match[1].slice(match[1].lastIndexOf("¿") + 1).trim();
    const folded = fold(question);
    if (!question || OFFER.test(folded)) continue;
    const bullets = LIST_CUE.test(folded)
      ? match[2].split("\n").filter((line) => /^\s*(?:[-*•]|\d+[.)])\s/.test(line))
        .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ""))
      : [];
    // «¿Paramos si te duele el pecho?» no pregunta si le duele.
    found.push([question.split(/\b(?:si|if|caso)\b/i)[0], ...bullets].join("\n"));
  }
  return found;
}
