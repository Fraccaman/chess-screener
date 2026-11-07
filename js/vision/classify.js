// Square classifier: a tiny CNN (N × [conv3x3 + ReLU + maxpool2] → dense + ReLU → dense)
// run in plain JS. Weights come from training/train.py; layer count and sizes are read
// from them (conv layers c1..cN, dense layers f1..fM).
import { squareBox } from './image.js';

/** Loads `<base>.json` (metadata) and `<base>.bin` (float32 weights). */
export async function loadModel(base) {
  const [meta, buf] = await Promise.all([
    fetch(base + '.json').then(r => r.json()),
    fetch(base + '.bin').then(r => r.arrayBuffer()),
  ]);
  return parseModel(meta, buf);
}

export function parseModel(meta, buf) {
  const all = new Float32Array(buf);
  const tensors = {};
  for (const { name, shape, offset } of meta.tensors) {
    tensors[name] = all.subarray(offset, offset + shape.reduce((a, b) => a * b, 1));
  }
  const layers = prefix => Object.keys(tensors)
    .filter(n => n.startsWith(prefix) && n.endsWith('.weight'))
    .map(n => n.slice(0, -'.weight'.length))
    .sort((a, b) => a.slice(1) - b.slice(1));
  return { classes: meta.classes, size: meta.size, tensors, conv: layers('c'), dense: layers('f') };
}

/** Class probabilities for one S×S input (normalised to v/255 - 0.5). */
export function predict(model, input) {
  const t = model.tensors;
  let a = input;
  let C = 1, S = model.size;
  for (const name of model.conv) {
    const w = t[name + '.weight'], b = t[name + '.bias'];
    a = conv3x3Relu(a, C, S, S, w, b, b.length);
    C = b.length;
    a = maxPool2(a, C, S, S);
    S >>= 1;
  }
  model.dense.forEach((name, i) => {
    a = dense(a, t[name + '.weight'], t[name + '.bias'], i < model.dense.length - 1);
  });
  return softmax(Array.from(a));
}

/** 64 probability vectors in screen order (row 0 = top of the image). */
export function classifyBoard(model, img, grid) {
  const probs = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      probs.push(predict(model, cropSquare(img.g, img.w, img.h, squareBox(grid, r, c), model.size)));
    }
  }
  return probs;
}

/**
 * Crops an integer box out of grayscale image `g` and area-averages it down to S×S,
 * matching PIL's Image.BOX resize used in training. Pixels outside the image count as 0.
 * Output is normalised to v/255 - 0.5.
 */
export function cropSquare(g, w, h, [x0, y0, x1, y1], S) {
  const out = new Float32Array(S * S);
  const cw = x1 - x0, ch = y1 - y0;
  const px = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : g[y * w + x]);
  for (let j = 0; j < S; j++) {
    const sy0 = (j * ch) / S, sy1 = ((j + 1) * ch) / S;
    for (let i = 0; i < S; i++) {
      const sx0 = (i * cw) / S, sx1 = ((i + 1) * cw) / S;
      let acc = 0, area = 0;
      for (let yy = Math.floor(sy0); yy < Math.ceil(sy1); yy++) {
        const wy = Math.min(yy + 1, sy1) - Math.max(yy, sy0);
        for (let xx = Math.floor(sx0); xx < Math.ceil(sx1); xx++) {
          const wx = Math.min(xx + 1, sx1) - Math.max(xx, sx0);
          acc += wx * wy * px(x0 + xx, y0 + yy);
          area += wx * wy;
        }
      }
      out[j * S + i] = acc / area / 255 - 0.5;
    }
  }
  return out;
}

// ---------- layers ----------

// Weights in PyTorch layout [O][C][3][3]; zero padding of 1.
function conv3x3Relu(inp, C, H, W, w, b, O) {
  const out = new Float32Array(O * H * W);
  for (let o = 0; o < O; o++) {
    const ob = o * H * W;
    out.fill(b[o], ob, ob + H * W);
    for (let c = 0; c < C; c++) {
      const ib = c * H * W;
      for (let ky = 0; ky < 3; ky++) {
        for (let kx = 0; kx < 3; kx++) {
          const wv = w[((o * C + c) * 3 + ky) * 3 + kx];
          const y0 = Math.max(0, 1 - ky), y1 = Math.min(H, H + 1 - ky);
          const x0 = Math.max(0, 1 - kx), x1 = Math.min(W, W + 1 - kx);
          for (let y = y0; y < y1; y++) {
            const orow = ob + y * W, irow = ib + (y + ky - 1) * W + kx - 1;
            for (let x = x0; x < x1; x++) out[orow + x] += wv * inp[irow + x];
          }
        }
      }
    }
  }
  for (let i = 0; i < out.length; i++) if (out[i] < 0) out[i] = 0;
  return out;
}

function maxPool2(inp, C, H, W) {
  const h = H >> 1, w = W >> 1;
  const out = new Float32Array(C * h * w);
  for (let c = 0; c < C; c++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = c * H * W + 2 * y * W + 2 * x;
        out[c * h * w + y * w + x] = Math.max(inp[i], inp[i + 1], inp[i + W], inp[i + W + 1]);
      }
    }
  }
  return out;
}

// Weights in PyTorch layout [O][N].
function dense(inp, w, b, relu) {
  const N = inp.length, O = b.length;
  const out = new Float32Array(O);
  for (let o = 0; o < O; o++) {
    let s = b[o];
    const base = o * N;
    for (let i = 0; i < N; i++) s += w[base + i] * inp[i];
    out[o] = relu && s < 0 ? 0 : s;
  }
  return out;
}

function softmax(z) {
  const m = Math.max(...z);
  const e = z.map(v => Math.exp(v - m));
  const sum = e.reduce((a, b) => a + b, 0);
  return e.map(v => v / sum);
}
