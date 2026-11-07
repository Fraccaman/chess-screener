"""Train the square classifier and export weights for the browser.

Usage: python train.py [--boards N] [--epochs E] [--widths 16,32,64] [--holdout]
  --holdout  keep a few piece sets out of training to measure generalisation (no export).

Writes ../model/pieces.{json,bin} (read by js/vision/classify.js) and out/model.pt.
Rendered datasets are cached in out/data_*.npz; delete them after changing gen.py.
"""
import argparse
import hashlib
import json
import os
from multiprocessing import Pool

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

import gen

ROOT = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.path.join(ROOT, "..", "model", "pieces")
CHECKPOINT_PATH = os.path.join(gen.OUT_DIR, "model.pt")
HOLDOUT = ["lichess/fantasy", "lichess/maestro", "chesscom/marble", "chesscom/wood"]
BATCH = 256
EVAL_BATCH = 4096
WORKERS = 8


class Net(nn.Module):
    """N x [conv3x3 + BN + ReLU + maxpool2] -> dense + ReLU -> dense.

    BatchNorm is folded into the conv weights on export, so the browser
    (js/vision/classify.js) only sees conv layers c1..cN and dense layers f1, f2.
    """

    def __init__(self, widths=(16, 32, 64), hidden=128, num_classes=len(gen.CLASSES)):
        super().__init__()
        self.convs = nn.ModuleList()
        self.bns = nn.ModuleList()
        c = 1
        for w in widths:
            self.convs.append(nn.Conv2d(c, w, 3, padding=1))
            self.bns.append(nn.BatchNorm2d(w))
            c = w
        side = gen.SIZE >> len(widths)
        self.f1 = nn.Linear(c * side * side, hidden)
        self.f2 = nn.Linear(hidden, num_classes)
        self.drop = nn.Dropout(0.3)

    def forward(self, x):
        for conv, bn in zip(self.convs, self.bns):
            x = F.max_pool2d(F.relu(bn(conv(x))), 2)
        x = self.drop(F.relu(self.f1(x.flatten(1))))
        return self.f2(x)

    def export_tensors(self):
        """(name, float32 array) pairs, BN folded into the convs. Call in eval mode."""
        out = []
        for i, (conv, bn) in enumerate(zip(self.convs, self.bns), 1):
            scale = bn.weight / torch.sqrt(bn.running_var + bn.eps)
            out.append((f"c{i}.weight", conv.weight * scale[:, None, None, None]))
            out.append((f"c{i}.bias", (conv.bias - bn.running_mean) * scale + bn.bias))
        for name in ("f1", "f2"):
            layer = getattr(self, name)
            out += [(f"{name}.weight", layer.weight), (f"{name}.bias", layer.bias)]
        return [(n, t.detach().cpu().numpy().astype(np.float32)) for n, t in out]


def _job(args):
    return gen.make_dataset(*args)


def build(n_boards, names, seed0, workers=WORKERS):
    """Renders boards in parallel (each worker gets its own seed); cached on disk."""
    key = hashlib.sha1(repr((n_boards, sorted(names), seed0, workers)).encode()).hexdigest()[:12]
    cache = os.path.join(gen.OUT_DIR, f"data_{key}.npz")
    if os.path.exists(cache):
        d = np.load(cache)
        return d["X"], d["Y"]
    chunk = max(1, n_boards // workers)
    with Pool(workers) as p:
        parts = p.map(_job, [(chunk, names, seed0 + i) for i in range(workers)])
    X, Y = np.concatenate([x for x, _ in parts]), np.concatenate([y for _, y in parts])
    os.makedirs(gen.OUT_DIR, exist_ok=True)
    np.savez(cache, X=X, Y=Y)
    return X, Y


def to_tensor(X):
    # same normalisation as the browser: v/255 - 0.5
    return torch.from_numpy(X).float().unsqueeze(1) / 255.0 - 0.5


def augment(xb):
    """Brightness/contrast jitter plus a little pixel noise."""
    n = len(xb)
    contrast = torch.empty(n, 1, 1, 1, device=xb.device).uniform_(0.8, 1.2)
    brightness = torch.empty(n, 1, 1, 1, device=xb.device).uniform_(-0.1, 0.1)
    return xb * contrast + brightness + torch.randn_like(xb) * 0.02


def predict(model, X, dev):
    model.eval()
    with torch.no_grad():
        return np.concatenate([
            model(to_tensor(X[i:i + EVAL_BATCH]).to(dev)).argmax(1).cpu().numpy()
            for i in range(0, len(X), EVAL_BATCH)
        ])


def report(model, X, Y, dev, top=6):
    """Square accuracy, share of boards with any mistake, and the commonest mistakes."""
    p = predict(model, X, dev)
    wrong = p != Y
    pairs = {}
    for t, q in zip(Y[wrong], p[wrong]):
        k = f"{gen.CLASSES[t]}->{gen.CLASSES[q]}"
        pairs[k] = pairs.get(k, 0) + 1
    common = ", ".join(f"{k} {v}" for k, v in sorted(pairs.items(), key=lambda kv: -kv[1])[:top])
    return f"{1 - wrong.mean():.4f} (boards wrong {wrong.reshape(-1, 64).any(1).mean():.1%}: {common})"


def export(model, path):
    """Flat float32 weights in <path>.bin plus tensor names/shapes/offsets in <path>.json."""
    model.eval()
    meta, arrays, offset = [], [], 0
    for name, a in model.export_tensors():
        meta.append({"name": name, "shape": list(a.shape), "offset": offset})
        arrays.append(a.ravel())
        offset += a.size
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".bin", "wb") as f:
        f.write(np.concatenate(arrays).tobytes())
    with open(path + ".json", "w") as f:
        json.dump({"classes": gen.CLASSES, "size": gen.SIZE, "tensors": meta}, f, indent=1)


def train_epoch(model, opt, sched, Xt, Yt, dev):
    model.train()
    perm = torch.randperm(len(Xt))
    total, steps = 0.0, 0
    for i in range(0, len(perm) - BATCH + 1, BATCH):
        idx = perm[i:i + BATCH]
        loss = F.cross_entropy(model(augment(Xt[idx].to(dev))), Yt[idx].to(dev), label_smoothing=0.05)
        opt.zero_grad()
        loss.backward()
        opt.step()
        sched.step()
        total += loss.item()
        steps += 1
    return total / steps


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--boards", type=int, default=4000)
    ap.add_argument("--epochs", type=int, default=10)
    ap.add_argument("--holdout", action="store_true", help="evaluate on unseen piece sets; no export")
    ap.add_argument("--widths", default="16,32,64", help="conv channels per block")
    ap.add_argument("--hidden", type=int, default=128)
    ap.add_argument("--lr", type=float, default=3e-3)
    args = ap.parse_args()

    names = sorted(gen.load_sets())
    train_names = [n for n in names if not (args.holdout and n in HOLDOUT)]
    print(f"{len(train_names)} training sets")
    X, Y = build(args.boards, train_names, 1000)
    Xv, Yv = build(400, train_names, 9000)
    Xh, Yh = build(400, HOLDOUT, 7000) if args.holdout else (None, None)
    print("train", X.shape, "class counts", np.bincount(Y, minlength=len(gen.CLASSES)))

    dev = "mps" if torch.backends.mps.is_available() else "cpu"
    model = Net(tuple(int(w) for w in args.widths.split(",")), args.hidden).to(dev)
    print("params", sum(p.numel() for p in model.parameters()))
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=args.epochs * (len(X) // BATCH))
    Xt, Yt = to_tensor(X), torch.from_numpy(Y)
    for ep in range(args.epochs):
        loss = train_epoch(model, opt, sched, Xt, Yt, dev)
        msg = f"epoch {ep + 1} loss {loss:.4f} val {(predict(model, Xv, dev) == Yv).mean():.4f}"
        if args.holdout:
            msg += f" holdout {(predict(model, Xh, dev) == Yh).mean():.4f}"
        print(msg, flush=True)

    print("val", report(model, Xv, Yv, dev))
    if args.holdout:
        print("holdout", report(model, Xh, Yh, dev))
        return
    export(model.cpu(), MODEL_PATH)
    torch.save(model.state_dict(), CHECKPOINT_PATH)
    print("exported to model/pieces.{json,bin}")


if __name__ == "__main__":
    main()
