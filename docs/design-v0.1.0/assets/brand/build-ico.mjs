#!/usr/bin/env node
// Build a PNG-in-ICO container from a folder of square PNG frames.
// Usage: node build-ico.mjs --input <frames-dir> --output <file.ico>
// Expected filenames: 16.png, 24.png, 32.png, 48.png, 64.png, 128.png, 256.png

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function arg(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const inputDir = arg('--input');
const outputFile = arg('--output');

if (!inputDir || !outputFile) {
  console.error('Usage: node build-ico.mjs --input <frames-dir> --output <file.ico>');
  process.exit(1);
}

if (!statSync(inputDir).isDirectory()) {
  console.error(`Not a directory: ${inputDir}`);
  process.exit(1);
}

const frames = readdirSync(inputDir)
  .filter((name) => /^\d+\.png$/.test(name))
  .map((name) => {
    const size = Number(name.slice(0, -4));
    const path = join(inputDir, name);
    const data = readFileSync(path);
    if (!data.subarray(0, 8).equals(PNG_SIGNATURE)) {
      throw new Error(`${name} is not a PNG`);
    }
    const width = data.readUInt32BE(16);
    const height = data.readUInt32BE(20);
    if (width !== size || height !== size) {
      throw new Error(`${name} is ${width}x${height}; expected ${size}x${size}`);
    }
    if (size < 16 || size > 256) {
      throw new Error(`${name} is outside the supported 16–256 px range`);
    }
    return { size, path, data };
  })
  .sort((a, b) => a.size - b.size);

if (frames.length === 0) {
  throw new Error(`No numeric PNG frames found in ${inputDir}`);
}

const header = Buffer.alloc(6 + frames.length * 16);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(frames.length, 4);

let imageOffset = header.length;
for (const [index, frame] of frames.entries()) {
  const entry = 6 + index * 16;
  header[entry] = frame.size === 256 ? 0 : frame.size;
  header[entry + 1] = frame.size === 256 ? 0 : frame.size;
  header[entry + 2] = 0;
  header[entry + 3] = 0;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(frame.data.length, entry + 8);
  header.writeUInt32LE(imageOffset, entry + 12);
  imageOffset += frame.data.length;
}

writeFileSync(outputFile, Buffer.concat([header, ...frames.map((frame) => frame.data)]));
console.log(`${outputFile}: ${frames.length} frames (${frames.map((frame) => frame.size).join(', ')} px)`);
