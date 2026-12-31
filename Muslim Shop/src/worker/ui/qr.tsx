import type { FC } from 'hono/jsx';
import { encode } from 'uqr';

/**
 * QR код. Прави се от самия адрес, за да не може кодът и написаното под него да се разминат.
 * Нарочно е обикновен: с точки и заоблени ъгли като в Revolut скенерите го четяха само понякога.
 */
export const Qr: FC<{ url: string; label: string }> = ({ url, label }) => {
  const { data, size } = encode(url, { ecc: 'M', border: 4 });
  const cells = data.flatMap((row, y) => row.flatMap((on, x) => (on ? `M${x} ${y}h1v1h-1z` : []))).join('');
  return (
    <svg class="qr" role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} fill="currentColor" shape-rendering="crispEdges"><path d={cells} /></svg>
  );
};
