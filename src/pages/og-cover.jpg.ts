import sharp from 'sharp';

// Build-time 1200x630 Open Graph / Twitter cover composed from three iconic public-domain
// portrait masterpieces in the museum's warm paper (#f7f5ef) and white mat (#fffefa) palette.
export async function GET() {
  const width = 1200;
  const height = 630;
  const bg = { r: 247, g: 245, b: 239, alpha: 1 };

  const files = [
    'public/art/mona-lisa.webp',
    'public/art/girl-with-a-pearl-earring.webp',
    'public/art/scream.webp',
  ];

  const pad = 12;
  const artHeight = 420;
  const gap = 32;

  const mats: { buffer: Buffer; width: number; height: number }[] = [];
  for (const file of files) {
    const resized = await sharp(file)
      .resize({ height: artHeight, withoutEnlargement: true })
      .toBuffer({ resolveWithObject: true });

    const matW = resized.info.width + pad * 2;
    const matH = resized.info.height + pad * 2;

    const mat = await sharp({
      create: { width: matW, height: matH, channels: 4, background: { r: 255, g: 254, b: 250, alpha: 1 } },
    })
      .composite([
        { input: resized.data, left: pad, top: pad },
        {
          input: Buffer.from(
            `<svg width="${matW}" height="${matH}" xmlns="http://www.w3.org/2000/svg"><rect x="0.5" y="0.5" width="${matW - 1}" height="${matH - 1}" fill="none" stroke="#deddd4" stroke-width="1"/></svg>`
          ),
          left: 0,
          top: 0,
        },
      ])
      .png()
      .toBuffer();

    mats.push({ buffer: mat, width: matW, height: matH });
  }

  const totalW = mats.reduce((sum, m) => sum + m.width, 0) + gap * (mats.length - 1);
  let left = Math.round((width - totalW) / 2);
  const top = Math.round((height - 54 - (artHeight + pad * 2)) / 2) + 12;

  const overlays: sharp.OverlayOptions[] = mats.map(m => {
    const item = { input: m.buffer, left, top };
    left += m.width + gap;
    return item;
  });

  // Subtle top sage-green bar and bottom gallery hairline with gold accent rule.
  const frameSvg = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${width}" height="6" fill="#465b49" />
      <line x1="56" y1="572" x2="1144" y2="572" stroke="#deddd4" stroke-width="1" />
      <rect x="56" y="572" width="120" height="3" fill="#bb9a5b" />
    </svg>`
  );
  overlays.push({ input: frameSvg, left: 0, top: 0 });

  const body = await sharp({
    create: { width, height, channels: 4, background: bg },
  })
    .composite(overlays)
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();

  return new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/jpeg' } });
}
