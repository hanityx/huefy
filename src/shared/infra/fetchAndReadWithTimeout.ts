const TIMEOUT_MS = 10_000;

// One deadline covers both headers and body. Race the read as well as aborting
// the transport: a stalled reader may never observe the signal.
export async function fetchAndReadWithTimeout<T>(
  input: string,
  init: RequestInit,
  read: (res: Response) => Promise<T>,
): Promise<T> {
  const controller = typeof AbortController === "undefined" ? null : new AbortController();
  const cancel = () => controller?.abort();
  if (init.signal?.aborted) cancel();
  else init.signal?.addEventListener("abort", cancel, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Supabase request timed out after ${TIMEOUT_MS}ms`));
      cancel();
    }, TIMEOUT_MS);
  });
  try {
    const request = fetch(input, { ...init, signal: controller?.signal ?? init.signal });
    const response = await Promise.race([request, timeout]);
    return await Promise.race([read(response), timeout]);
  } finally {
    init.signal?.removeEventListener("abort", cancel);
    clearTimeout(timer);
  }
}
