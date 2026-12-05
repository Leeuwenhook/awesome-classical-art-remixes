import sharp from 'sharp';
import { loadData } from '../../../scripts/data.mjs';
import { THUMB_WIDTH } from '../../lib/site.mjs';

// Smaller copies of each painting for the room tiles and phones; the full image stays the canonical source.
export function getStaticPaths() {
  return loadData().artworks.map(a => ({ params: { id: a.id }, props: { image: a.image } }));
}

export async function GET({ props }: { props: { image: string } }) {
  const body = await sharp(`public/${props.image}`)
    .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
    .webp({ quality: 72 })
    .toBuffer();
  return new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/webp' } });
}
