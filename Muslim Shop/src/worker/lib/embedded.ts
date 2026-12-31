export type App = 'tiktok' | 'facebook' | 'instagram' | 'other';

export function detectApp(userAgent: string | undefined): App {
  const ua = userAgent ?? '';
  if (/musical_ly|BytedanceWebview|TikTok|trill_/i.test(ua)) return 'tiktok';
  if (/Instagram/i.test(ua)) return 'instagram';
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'facebook';
  return 'other';
}
