import hashlib, json, time, sys
import numpy as np
import pyarrow as pa
import gen, pipe

def sha(b): return hashlib.sha256(b).hexdigest()[:16]

def run():
    out = {"numpy": np.__version__, "pyarrow": pa.__version__}
    rows = 100_000
    # (a) same seed, different chunk sizes (including sizes that are not multiples of the logical block)
    crcs = {}
    for cs in [10_000, 50_000, 7_000, 33_333, 100_000]:
        r = pipe.Run(7, "csv")
        for s in range(0, rows, cs): r.next(s, min(cs, rows - s), s == 0)
        crcs[str(cs)] = [r.crc, r.bytes]
    out["chunk_sizes_crc"] = crcs
    out["chunk_size_independent"] = len({tuple(v) for v in crcs.values()}) == 1
    out["different_seed_differs"] = pipe.Run(8, "csv").next(0, 1000, True) != pipe.Run(7, "csv").next(0, 1000, True)
    # (b) random access: recompute rows far from the start without generating what comes before
    full = gen.make_chunk(7, 0, 100_000)
    ok = True
    for start, n in [(73_421, 5), (99_995, 5), (10_000, 1), (9_999, 2), (50_000, 20_000)]:
        ok &= full.slice(start, n).equals(gen.make_chunk(7, start, n))
    out["random_access_equal"] = bool(ok)
    # (c) stream stability: Generator methods vs raw words, same bit generator state
    key = np.random.SeedSequence([12345, 1, 1]).generate_state(2, dtype=np.uint64)
    def bg(): return np.random.Philox(key=key, counter=np.array([0, 5, 0, 0], dtype=np.uint64))
    g = np.random.Generator(bg()); p = np.array([.5, .3, .15, .05])
    I = lambda a: np.asarray(a).astype("<i8").tobytes()
    F = lambda a: np.asarray(a).astype("<f8").tobytes()
    parts = {"integers": I(g.integers(0, 1000, 1000)), "normal": F(g.normal(0, 1, 1000)), "choice_p": I(g.choice(4, size=1000, p=p)), "random": F(g.random(1000)), "permutation": I(g.permutation(1000))}
    out["digest_generator_methods"] = {k: sha(v) for k, v in parts.items()}
    out["default_int_itemsize_bytes"] = int(np.array([1]).dtype.itemsize); out["intp_itemsize_bytes"] = int(np.dtype(np.intp).itemsize)
    out["digest_raw_words"] = sha(bg().random_raw(1000).tobytes())
    out["digest_own_transforms"] = sha(gen.rint(bg().random_raw(1000), 0, 1000).tobytes() + gen.u01(bg().random_raw(1000)).tobytes())
    out["digest_seedsequence_state"] = sha(key.tobytes())
    # (d) Feistel bijection: uniqueness without a set, random access
    f = {}
    for N in [1_000_000, 1_234_567, 5_000_000]:
        t = time.perf_counter(); full_p = gen.feistel_perm(np.arange(N), N, 99); el = time.perf_counter() - t
        uniq = len(np.unique(full_p)) == N and int(full_p.max()) < N
        sub = gen.feistel_perm(np.arange(777_000, 777_100), N, 99) if N > 777_100 else None
        f[str(N)] = {"bijection": bool(uniq), "random_access_equal": bool(sub is None or (sub == full_p[777_000:777_100]).all()), "seconds": round(el, 2), "digest": sha(full_p[:100_000].tobytes() + full_p[-100_000:].tobytes())}
    out["feistel"] = f
    return out

if __name__ == "__main__":
    print(json.dumps(run()))
