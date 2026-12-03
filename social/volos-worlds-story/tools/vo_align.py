"""Place James's voiceover lines on the reel's scene/card times.
usage: python align.py <tempo> -> vo_aligned.wav (48 kHz mono, raw level) + placement report"""
import json, subprocess, sys, wave
import numpy as np

TEMPO = float(sys.argv[1]) if len(sys.argv) > 1 else 1.05
END = 83.4
SR = 48000
GAPMAX, GAPMIN_CUE = 0.35, 0.30   # cap pauses inside a line; minimum gap between lines
PRE, POST = 0.07, 0.14

W = json.load(open(sys.argv[2] if len(sys.argv) > 2 else 'words.json'))
# tempo-stretch the whole source once (pitch kept), scale word times to match
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', __import__('os').environ.get('SRC', 'vo16.wav'), '-af', f'highpass=f=80,atempo={TEMPO}',
                '-ar', str(SR), '-ac', '1', 'src.wav'], check=True)
with wave.open('src.wav') as f:
    src = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32)
W = [[a / TEMPO, b / TEMPO, w] for a, b, w in W]
txt = [w.lower().strip('.,!?') for _, _, w in W]

def find(seq, after=0):
    s = seq.lower().split()
    for i in range(after, len(txt)):
        if txt[i:i + len(s)] == s: return i
    raise SystemExit('not found: ' + seq)

CUES = [(0.6, 'Next August'), (7.6, 'The road to'), (12.6, 'Five days in'), (14.9, 'The spring'),
        (17.2, 'Nine days'), (19.5, 'A weekend'), (21.8, 'and one at'), (24.1, 'Four days in'),
        (26.4, 'Six more'), (28.7, 'Then Largs'), (31.0, 'Then the Nationals'), (33.3, 'and then Volos'),
        (36.3, 'Twelve days in'), (46.0, 'Up to'), (53.0, 'Expect heat'), (64.0, 'Entries by'),
        (77.0, 'The same two')]
idx, last = [], 0
for t, s in CUES:
    last = find(s, last); idx.append((t, last))
idx.append((None, len(W)))

out = np.zeros(int((END + 1) * SR), np.float32)
fade = int(0.012 * SR); ramp = np.linspace(0, 1, fade)
cursor = 0.0; rows = []
for k in range(len(idx) - 1):
    target, i0 = idx[k]; i1 = idx[k + 1][1]
    # split this line into runs at pauses > GAPMAX
    runs, r = [], [i0]
    for i in range(i0 + 1, i1):
        if W[i][0] - W[i - 1][1] > GAPMAX: runs.append(r); r = [i]
        else: r.append(i)
    runs.append(r)
    start = max(target, cursor + GAPMIN_CUE); t = start
    for j, r in enumerate(runs):
        a = W[r[0]][0] - PRE
        b = W[r[-1]][1] + POST
        if r[-1] + 1 < len(W): b = min(b, W[r[-1] + 1][0] - 0.02)
        if r[0] > 0: a = max(a, W[r[0] - 1][1] + 0.02)
        seg = src[int(a * SR):int(b * SR)].copy()
        seg[:fade] *= ramp; seg[-fade:] *= ramp[::-1]
        p = int(t * SR); out[p:p + len(seg)] += seg[:len(out) - p]
        t += len(seg) / SR
        if j + 1 < len(runs): t += min(GAPMAX, W[runs[j + 1][0]][0] - W[r[-1]][1]) - (PRE + POST) * 0.5
    cursor = t
    rows.append(f'{target:6.2f} -> {start:6.2f}-{t:6.2f}  drift {start - target:+.2f}  ' + ' '.join(w for _, _, w in W[i0:i1]))
print('\n'.join(rows)); print(f'speech ends {cursor:.2f} of {END}')
out = out[:int(END * SR)]
with wave.open('vo_aligned.wav', 'wb') as f:
    f.setnchannels(1); f.setsampwidth(2); f.setframerate(SR)
    f.writeframes(np.clip(out, -32768, 32767).astype(np.int16).tobytes())
