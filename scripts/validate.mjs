import { loadData } from './data.mjs';
const { artworks, remixes } = loadData();
console.log(`Validated ${artworks.length} artworks and ${remixes.length} remixes.`);
