// Builds appPackage.zip from the appManifest/ folder for Teams sideloading.
// The three files (manifest.json, color.png, outline.png) are placed at the
// ZIP ROOT, as Teams requires. No external deps — uses built-in zlib + a
// minimal ZIP writer.
//
// Run with:  npm run package
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const manifestDir = path.join(__dirname, '..', 'appManifest');
const outPath = path.join(__dirname, '..', 'appPackage.zip');
const files = ['manifest.json', 'color.png', 'outline.png'];

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const localParts = [];
const centralParts = [];
let offset = 0;

for (const name of files) {
  const full = path.join(manifestDir, name);
  if (!fs.existsSync(full)) {
    console.error(`Missing file: ${full}`);
    process.exit(1);
  }
  const content = fs.readFileSync(full);
  const compressed = zlib.deflateRawSync(content);
  const crc = crc32(content);
  const nameBuf = Buffer.from(name);

  // Local file header
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(20, 4); // version needed
  lh.writeUInt16LE(0, 6); // flags
  lh.writeUInt16LE(8, 8); // method: deflate
  lh.writeUInt16LE(0, 10); // mod time
  lh.writeUInt16LE(0, 12); // mod date
  lh.writeUInt32LE(crc, 14);
  lh.writeUInt32LE(compressed.length, 18);
  lh.writeUInt32LE(content.length, 22);
  lh.writeUInt16LE(nameBuf.length, 26);
  lh.writeUInt16LE(0, 28);
  localParts.push(lh, nameBuf, compressed);

  // Central directory header
  const ch = Buffer.alloc(46);
  ch.writeUInt32LE(0x02014b50, 0);
  ch.writeUInt16LE(20, 4);
  ch.writeUInt16LE(20, 6);
  ch.writeUInt16LE(0, 8);
  ch.writeUInt16LE(8, 10);
  ch.writeUInt16LE(0, 12);
  ch.writeUInt16LE(0, 14);
  ch.writeUInt32LE(crc, 16);
  ch.writeUInt32LE(compressed.length, 20);
  ch.writeUInt32LE(content.length, 24);
  ch.writeUInt16LE(nameBuf.length, 28);
  ch.writeUInt16LE(0, 30);
  ch.writeUInt16LE(0, 32);
  ch.writeUInt16LE(0, 34);
  ch.writeUInt16LE(0, 36);
  ch.writeUInt32LE(0, 38);
  ch.writeUInt32LE(offset, 42);
  centralParts.push(ch, nameBuf);

  offset += lh.length + nameBuf.length + compressed.length;
}

const centralDir = Buffer.concat(centralParts);
const localData = Buffer.concat(localParts);

const eocd = Buffer.alloc(22);
eocd.writeUInt32LE(0x06054b50, 0);
eocd.writeUInt16LE(0, 4);
eocd.writeUInt16LE(0, 6);
eocd.writeUInt16LE(files.length, 8);
eocd.writeUInt16LE(files.length, 10);
eocd.writeUInt32LE(centralDir.length, 12);
eocd.writeUInt32LE(localData.length, 16);
eocd.writeUInt16LE(0, 20);

fs.writeFileSync(outPath, Buffer.concat([localData, centralDir, eocd]));

// Guard: warn if the manifest still has a placeholder.
const manifest = fs.readFileSync(path.join(manifestDir, 'manifest.json'), 'utf8');
if (manifest.includes('${{')) {
  console.warn('⚠️  manifest.json still contains a ${{...}} placeholder — replace it before uploading.');
}

console.log(`✅ Wrote ${outPath} (${fs.statSync(outPath).size} bytes) with: ${files.join(', ')}`);
