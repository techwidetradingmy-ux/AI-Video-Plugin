import { Buffer } from 'node:buffer';

// Use a shared RGB palette so all product contact sheets fit a single GIF.
const palette = Buffer.alloc(256 * 3);
for (let index = 0; index < 256; index++) {
  palette[index * 3] = Math.round((index >> 5) * 255 / 7);
  palette[index * 3 + 1] = Math.round((index >> 2 & 7) * 255 / 7);
  palette[index * 3 + 2] = (index & 3) * 85;
}

function word(value) {
  return Buffer.from([value & 255, value >> 8]);
}

function imageData(pixels) {
  // Reset before the dictionary overflows nine bits. This keeps the code width
  // constant while still compressing the repeated patterns in each sheet.
  const dictionary = new Map();
  const bytes = [];
  let nextCode = 258;
  let pending = 0;
  let bits = 0;
  function emit(code) {
    pending |= code << bits;
    bits += 9;
    while (bits >= 8) {
      bytes.push(pending & 255);
      pending >>= 8;
      bits -= 8;
    }
  }
  emit(256);
  let prefix = pixels[0];
  for (let index = 1; index < pixels.length; index++) {
    const pixel = pixels[index];
    const pair = (prefix << 8) | pixel;
    const code = dictionary.get(pair);
    if (code !== undefined) {
      prefix = code;
      continue;
    }
    emit(prefix);
    if (nextCode === 511) {
      emit(256);
      dictionary.clear();
      nextCode = 258;
    } else {
      dictionary.set(pair, nextCode++);
    }
    prefix = pixel;
  }
  emit(prefix);
  emit(257);
  if (bits) bytes.push(pending & 255);
  const data = Buffer.from(bytes);
  const blocks = [Buffer.of(8)];
  for (let offset = 0; offset < data.length; offset += 255) {
    const block = data.subarray(offset, offset + 255);
    blocks.push(Buffer.of(block.length), block);
  }
  blocks.push(Buffer.of(0));
  return Buffer.concat(blocks);
}

export function storyboardGif(width, height, frames) {
  const parts = [
    Buffer.from('GIF89a'), word(width), word(height), Buffer.of(0xf7, 0, 0), palette,
    Buffer.of(0x21, 0xff, 11), Buffer.from('NETSCAPE2.0'), Buffer.of(3, 1, 0, 0, 0),
  ];
  for (const pixels of frames) {
    if (pixels.length !== width * height) throw Error('Invalid storyboard GIF frame.');
    parts.push(
      Buffer.of(0x21, 0xf9, 4, 4), word(150), Buffer.of(0, 0),
      Buffer.of(0x2c, 0, 0, 0, 0), word(width), word(height), Buffer.of(0),
      imageData(pixels),
    );
  }
  parts.push(Buffer.of(0x3b));
  return Buffer.concat(parts);
}
