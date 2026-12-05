import sharp from 'sharp';

// Dev-only stand-in remix image for design review; nothing is emitted in production builds.
export function getStaticPaths() { return import.meta.env.DEV ? [{ params: { name: 'remix' } }] : []; }
export async function GET() {
  const body = await sharp('public/art/mona-lisa.webp').resize({ width: 800 }).modulate({ saturation: 2.4, hue: 140, brightness: 1.05 }).linear(1.15, -12).webp({ quality: 80 }).toBuffer();
  return new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/webp' } });
}
