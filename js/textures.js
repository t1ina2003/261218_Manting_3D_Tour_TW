const tau = 2 * Math.PI;
const smooth = t => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

// Wrap lattice indices so the interpolated grain continues across UV seams.
function noise(cols, rows, random) {
  const grid = Float32Array.from({ length: cols * rows }, random);
  return (u, v) => {
    const x = u * cols, y = v * rows;
    const i = Math.floor(x), j = Math.floor(y);
    const a = i % cols, b = (i + 1) % cols;
    const top = (j % rows) * cols, bottom = ((j + 1) % rows) * cols;
    const t = smooth(x - i);
    return mix(mix(grid[top + a], grid[top + b], t),
      mix(grid[bottom + a], grid[bottom + b], t), smooth(y - j));
  };
}

export function makeTextures(THREE) {
  let seed = 12345;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  }

  // Sample pixel centers. RGB values are already in sRGB byte space.
  function map(size, sample) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(size, size);
    const data = pixels.data;
    let i = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [r, g = r, b = g] = sample((x + .5) / size, (y + .5) / size, x, y);
        data[i++] = r;
        data[i++] = g;
        data[i++] = b;
        data[i++] = 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  }

  function timber(dark) {
    const bend = noise(3, 5, random);
    const grain = noise(6, 128, random);
    const tone = noise(2, 12, random);
    return map(512, (u, v) => {
      const h = v + .038 * bend(u, v);
      const fiber = grain(u, h + 1);
      const ring = (.5 + .5 * Math.cos(tau * (32 * h + .06 * fiber))) ** 5;
      const light = (dark ? 212 : 244) + 10 * tone(u, v)
        + 8 * fiber - (dark ? 32 : 22) * ring + 4 * random();
      return [light, light - (dark ? 9 : 5), light - (dark ? 18 : 12)];
    });
  }
  const wood = timber(false), woodDark = timber(true);

  function weave(x, y, pitch) {
    // Center the UV seam within a thread.
    x += pitch / 2;
    y += pitch / 2;
    const over = (Math.floor(x / pitch) + Math.floor(y / pitch)) % 2;
    return Math.sin(Math.PI * (((over ? x : y) % pitch) + .5) / pitch) - .65;
  }
  const fabric = map(256, (u, v, x, y) =>
    [235 + 26 * weave(x, y, 4) + 5 * random()]);

  const cloud = noise(4, 4, random);
  const ripple = noise(16, 16, random);
  const fleck = noise(64, 64, random);
  const marble = map(512, (u, v) => {
    const base = cloud(u, v);
    const shift = .65 * base + .14 * ripple(u, v) + .035 * fleck(u, v);
    const vein = Math.abs(Math.sin(Math.PI * (2 * u + 3 * v + shift)));
    const branch = Math.abs(Math.sin(Math.PI * (u + 2 * v + shift)));
    const light = 249 + 5 * base + 2 * random() - 38 * Math.exp(-14 * vein)
      - 14 * Math.exp(-4 * vein) - 19 * Math.exp(-20 * branch);
    return [light, light, light + 1];
  });

  const shades = Array.from({ length: 16 }, () => 6 * random());
  const tile = map(512, (u, v, x, y) => {
    const edge = Math.min(x % 128, y % 128, 127 - x % 128, 127 - y % 128);
    const shade = shades[Math.floor(u * 4) + 4 * Math.floor(v * 4)];
    return [(edge === 0 ? 194 : edge === 1 ? 226 : 244 + shade) + 2 * random()];
  });
  const wall = map(256, () => [249 + 5 * random()]);
  const rug = map(512, (u, v, x, y) => {
    const edge = Math.min(x, y, 511 - x, 511 - y);
    const border = edge < 5 || (edge >= 16 && edge < 30) || (edge >= 34 && edge < 37);
    const light = (border ? 193 : 235) + 32 * weave(x, y, 8) + 9 * random();
    return [light, light - 2, light - 6];
  });

  const stains = noise(7, 7, random);
  const grit = noise(48, 48, random);
  const concrete = map(512, (u, v) => {
    const stain = Math.max(0, stains(u, v) + .2 * grit(u, v));
    const light = 231 - 25 * stain + 7 * grit(u, v) + 12 * random();
    return [light, light, light - 2];
  });
  const patches = noise(9, 9, random);
  const blades = noise(128, 64, random);
  const grass = map(256, (u, v) => {
    const light = 222 + 13 * patches(u, v) + 17 * blades(u, v) + 19 * random();
    return [light - 34, light, light - 55];
  });

  return { wood, woodDark, fabric, marble, tile, wall, rug, concrete, grass };
}

export function applyTexture(material, texture, repeatX = 1, repeatY = 1) {
  const map = texture.clone();
  map.repeat.set(repeatX, repeatY);
  material.map = map;
  material.needsUpdate = true;
  return material;
}
