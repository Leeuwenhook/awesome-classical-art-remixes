import { readdirSync } from 'node:fs';
import sharp from 'sharp';
import { thumbWidths } from '../../../lib/site.mjs';

// Pre-renders smaller WebP copies of every local artwork so galleries load fast.
export function getStaticPaths() {
  const files = readdirSync('public/art').filter(f => f.endsWith('.webp')).map(f => f.replace(/\.webp$/, ''));
  return thumbWidths.flatMap(w => files.map(file => ({ params: { w: String(w), file } })));
}

export async function GET({ params }: { params: { w: string; file: string } }) {
  const body = await sharp(`public/art/${params.file}.webp`).resize({ width: Number(params.w), withoutEnlargement: true }).webp({ quality: 76, effort: 5 }).toBuffer();
  return new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/webp' } });
}
