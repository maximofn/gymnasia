/**
 * `XMLHttpRequest` mínimo construido sobre `fetch`, para ejecutar a Coach en Node.
 *
 * La app habla con Anthropic mediante XHR incluso en la web, y Node no lo tiene.
 * Esta versión lee la respuesta entera y después avisa como lo haría un XHR al
 * terminar. El parser del stream recibe el mismo texto, solo que de una vez:
 * para medir qué hace Coach no hace falta el streaming letra a letra.
 *
 * Usa el `fetch` que se le pase, así que también pasa por el grabador o el
 * reproductor de respuestas del arnés.
 */
type Handler = (() => void) | null;

export function createFetchXmlHttpRequest(fetchImpl: typeof fetch) {
  return class FetchXmlHttpRequest {
    static readonly UNSENT = 0;
    static readonly OPENED = 1;
    static readonly DONE = 4;
    readonly UNSENT = 0;
    readonly OPENED = 1;
    readonly DONE = 4;

    readyState = 0;
    status = 0;
    responseText = "";
    timeout = 0;
    onreadystatechange: Handler = null;
    onprogress: Handler = null;
    onerror: Handler = null;
    ontimeout: Handler = null;
    onload: Handler = null;

    private method = "GET";
    private url = "";
    private headers: Record<string, string> = {};
    private controller = new AbortController();
    private timedOut = false;

    open(method: string, url: string): void {
      this.method = method;
      this.url = url;
      this.readyState = 1;
    }

    setRequestHeader(name: string, value: string): void {
      this.headers[name] = value;
    }

    abort(): void {
      this.controller.abort();
    }

    send(body?: string | null): void {
      const timer = this.timeout > 0
        ? setTimeout(() => {
          this.timedOut = true;
          this.controller.abort();
        }, this.timeout)
        : null;
      void (async () => {
        try {
          const response = await fetchImpl(this.url, {
            method: this.method,
            headers: this.headers,
            body: body ?? undefined,
            signal: this.controller.signal,
          });
          this.status = response.status;
          this.responseText = await response.text();
          this.readyState = 4;
          this.onprogress?.();
          this.onreadystatechange?.();
          this.onload?.();
        } catch {
          this.readyState = 4;
          if (this.timedOut) this.ontimeout?.();
          else this.onerror?.();
          this.onreadystatechange?.();
        } finally {
          if (timer) clearTimeout(timer);
        }
      })();
    }
  };
}
