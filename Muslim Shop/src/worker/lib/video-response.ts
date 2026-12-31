const SINGLE_RANGE = /^bytes=(\d+-\d*|-\d+)$/;

/**
 * Подава файл от R2 с Range, If-Range и HEAD. Правото вече е проверено.
 * Най-много 2 операции към R2 на заявка: на това стъпва сметката „0 €“ (test/cost.test.ts).
 */
export async function videoResponse(req: Request, bucket: R2Bucket, key: string, cacheControl: string): Promise<Response> {
  const headers = new Headers({ 'Accept-Ranges': 'bytes', 'Cache-Control': cacheControl, 'Content-Type': 'video/mp4',
    Vary: 'Sec-Fetch-Dest' }); // запазеното от плейъра да не се покаже в отделен раздел

  const range = req.headers.get('Range');
  const wantsRange = req.method === 'GET' && range !== null && SINGLE_RANGE.test(range);

  if (req.method === 'HEAD' || wantsRange) {
    const head = await bucket.head(key);
    if (!head) return new Response('Not found', { status: 404 });
    headers.set('ETag', head.httpEtag);

    if (req.method === 'HEAD') {
      headers.set('Content-Length', String(head.size));
      return new Response(null, { headers });
    }
    const ifRange = req.headers.get('If-Range');
    if (!ifRange || ifRange === head.httpEtag) {
      const [from, to] = range!.slice('bytes='.length).split('-') as [string, string];
      const start = from === '' ? Math.max(0, head.size - Number(to)) : Number(from);
      const end = from === '' || to === '' ? head.size - 1 : Math.min(Number(to), head.size - 1);
      if (start >= head.size || start > end) {
        headers.set('Content-Range', `bytes */${head.size}`);
        headers.delete('Content-Type');
        return new Response(null, { status: 416, headers });
      }
      const part = await bucket.get(key, { range: { offset: start, length: end - start + 1 } });
      if (!part || part.etag !== head.etag) { // сменен между двете операции; плейърът опитва пак
        await part?.body.cancel();
        return new Response('Retry', { status: 503, headers: { 'Retry-After': '1' } });
      }
      headers.set('Content-Range', `bytes ${start}-${end}/${head.size}`);
      headers.set('Content-Length', String(end - start + 1));
      return new Response(part.body, { status: 206, headers });
    }
  }
  const full = await bucket.get(key);
  if (!full) return new Response('Not found', { status: 404 });
  headers.set('ETag', full.httpEtag);
  headers.set('Content-Length', String(full.size));
  return new Response(full.body, { headers });
}
