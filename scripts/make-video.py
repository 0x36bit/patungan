#!/usr/bin/env python3
"""Render the 90-second Patungan demo video locally (PIL frames -> ffmpeg).

Scenes use the app's receipt aesthetic, the real board screenshot, and tx
hashes from live testnet runs (judge mode + USDC proof, 2026-12-19).
Output: video/patungan-demo-90s.mp4 (+ poster png + .srt captions).
"""
import subprocess, sys, textwrap
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "video"
OUT.mkdir(exist_ok=True)
W, H, FPS, DUR = 1280, 720, 24, 90

INK = (11, 46, 42); PAPER = (234, 244, 239); CARD = (253, 254, 251)
SAMBAL = (228, 87, 46); KUNYIT = (242, 183, 5); DAUN = (30, 122, 79)
LINE = (201, 221, 210); MUTED = (82, 118, 107); WHITE = (255, 255, 255)

FD = "/usr/share/fonts/truetype/dejavu/"
def font(name, size): return ImageFont.truetype(FD + name, size)
B = lambda s: font("DejaVuSans-Bold.ttf", s)
R = lambda s: font("DejaVuSans.ttf", s)
M = lambda s: font("DejaVuSansMono.ttf", s)
MB = lambda s: font("DejaVuSansMono-Bold.ttf", s)

board = Image.open(ROOT / "screenshots/board-desktop.png").convert("RGB")

def wrap(draw, text, f, width):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=f) <= width: cur = t
        else: lines.append(cur); cur = w
    if cur: lines.append(cur)
    return lines

def text_block(d, x, y, text, f, fill, width, lh=1.25, align="left"):
    for line in wrap(d, text, f, width):
        tx = x if align == "left" else x + (width - d.textlength(line, font=f)) / 2
        d.text((tx, y), line, font=f, fill=fill)
        y += f.size * lh
    return y

def base(t):
    img = Image.new("RGB", (W, H), PAPER)
    d = ImageDraw.Draw(img)
    d.ellipse([W - 420, -260, W + 160, 220], fill=(247, 232, 190))
    d.ellipse([-220, H - 240, 260, H + 200], fill=(214, 235, 222))
    # header coin + brand
    d.ellipse([48, 36, 104, 92], fill=KUNYIT, outline=INK, width=4)
    d.text((64, 48), "P", font=B(34), fill=INK)
    d.text((120, 40), "Patungan", font=B(30), fill=INK)
    d.text((120, 76), "group split bill · automatic refunds · Stellar testnet", font=R(16), fill=MUTED)
    # progress bar
    d.rectangle([0, H - 8, W * t / DUR, H], fill=SAMBAL)
    d.text((W - 130, H - 42), f"{int(t)}s / 90s", font=M(16), fill=MUTED)
    return img, d

def caption(d, text):
    f = B(24)
    lines = wrap(d, text, f, W - 240)
    bh = len(lines) * 32 + 22
    d.rounded_rectangle([90, H - 70 - bh, W - 90, H - 70], 14, fill=INK)
    y = H - 70 - bh + 12
    for line in lines:
        d.text(((W - d.textlength(line, font=f)) / 2, y), line, font=f, fill=WHITE)
        y += 32

def receipt(d, x, y, w, title, rows, total):
    h = 92 + len(rows) * 44 + 58
    d.rounded_rectangle([x + 8, y + 8, x + w + 8, y + h + 8], 10, fill=INK)
    d.rounded_rectangle([x, y, x + w, y + h], 10, fill=CARD, outline=INK, width=3)
    d.text((x + (w - d.textlength(title, font=B(28))) / 2, y + 18), title, font=B(28), fill=INK)
    for i in range(x + 24, x + w - 24, 18):
        d.line([i, y + 66, i + 10, y + 66], fill=LINE, width=3)
    ry = y + 82
    for name, amt, status, color in rows:
        d.text((x + 28, ry), name, font=B(22), fill=INK)
        d.text((x + w - 28 - d.textlength(amt, font=MB(21)), ry), amt, font=MB(21), fill=INK)
        if status:
            sw = d.textlength(status, font=B(15)) + 22
            sx = x + 28 + d.textlength(name, font=B(22)) + 14
            d.rounded_rectangle([sx, ry + 1, sx + sw, ry + 27], 13, fill=color, outline=INK, width=2)
            d.text((sx + 11, ry + 5), status, font=B(15), fill=INK if color != SAMBAL else WHITE)
        ry += 44
    d.line([x + 24, ry + 2, x + w - 24, ry + 2], fill=LINE, width=3)
    d.text((x + 28, ry + 12), "Total", font=B(24), fill=INK)
    d.text((x + w - 28 - d.textlength(total, font=MB(23)), ry + 12), total, font=MB(23), fill=INK)
    return y + h

def check_row(d, x, y, text, state, hash_=None):
    icon, color = {"ok": ("✓", DAUN), "run": ("◌", SAMBAL), "rej": ("✕", SAMBAL), "wait": ("○", MUTED)}[state]
    d.text((x, y), icon, font=B(26), fill=color)
    d.text((x + 42, y + 2), text, font=B(23) if state != "wait" else R(23), fill=INK if state != "wait" else MUTED)
    if hash_:
        d.text((x + 42, y + 34), hash_[:40] + "…", font=M(16), fill=MUTED)
        return y + 66
    return y + 42

def scene(t):
    img, d = base(t)
    if t < 9:  # problem
        y = text_block(d, 70, 150, "Split the bill without fronting,", B(54), INK, 760, 1.12)
        d.rectangle([70, y + 44, 70 + d.textlength("without money getting", font=B(54)), y + 62], fill=KUNYIT)
        text_block(d, 70, y + 2, "without money getting stuck.", B(54), INK, 900, 1.12)
        text_block(d, 70, 400, "Makan bareng, kos, arisan, group trips — the organizer fronts the money, chases the WhatsApp group, and someone's cash gets stuck.", R(25), MUTED, 640, 1.35)
        receipt(d, 800, 170, 410, "Makan bareng",
                [("Budi", "10 XLM", "locked", KUNYIT), ("Sari", "10 XLM", "locked", KUNYIT),
                 ("Andi", "10 XLM", "locked", KUNYIT), ("Rina", "10 XLM", "not paid", WHITE)], "40 XLM")
        caption(d, "Patungan removes the organizer from custody — completely.")
    elif t < 20:  # mechanism
        text_block(d, 70, 140, "The deadline is enforced by the protocol", B(44), INK, 1140, 1.15)
        for i, (who, pred, note, color) in enumerate([
            ("ORGANIZER", "before_absolute_time(deadline)", "can claim only BEFORE the deadline", DAUN),
            ("PAYER", "not(before_absolute_time(deadline))", "can refund themselves only AFTER it", SAMBAL)]):
            x = 70 + i * 585
            d.rounded_rectangle([x, 250, x + 555, 470], 16, fill=CARD, outline=INK, width=3)
            d.rectangle([x, 250, x + 555, 302], fill=color)
            d.text((x + 26, 260), who, font=B(26), fill=WHITE)
            d.text((x + 26, 330), "claimable balance claimant", font=R(19), fill=MUTED)
            text_block(d, x + 26, 362, pred, MB(21), INK, 505, 1.3)
            text_block(d, x + 26, 420, note, B(20), INK, 505, 1.3)
        text_block(d, 70, 510, "Each share locks in a Stellar claimable balance. Early refund? Rejected on-chain. Late claim? Rejected on-chain.", R(24), MUTED, 1140, 1.35)
        caption(d, "No server. No custodian. op_cannot_claim guards both sides.")
    elif t < 32:  # product / screenshot pan
        text_block(d, 70, 140, "One link for the group chat", B(44), INK, 560, 1.15)
        for i, s in enumerate(["Create a pool — title, total, names, deadline, XLM or USDC",
                               "Share the link; status is read live from Horizon",
                               "Pay with a demo account, QR / SEP-7, or Freighter"]):
            d.ellipse([70, 262 + i * 86, 112, 304 + i * 86], fill=KUNYIT, outline=INK, width=3)
            d.text((84, 270 + i * 86), str(i + 1), font=B(22), fill=INK)
            text_block(d, 132, 258 + i * 86, s, R(23), INK, 470, 1.3)
        # screenshot crop, slow pan down
        p = (t - 20) / 12
        crop_h = 900
        top = int((board.height - crop_h) * min(1, p * 1.15))
        shot = board.crop((0, top, board.width, top + crop_h)).resize((560, 394))
        img.paste(shot, (660, 150))
        d.rounded_rectangle([660, 150, 1220, 544], 12, outline=INK, width=3)
        caption(d, "The pool lives in the URL. Money state comes from Horizon — anyone can verify.")
    elif t < 50:  # judge pool A
        text_block(d, 70, 132, "Judge mode — Pool A: target met", B(42), INK, 1140)
        steps = [
            (32, "5 throwaway accounts funded by Friendbot", "ok", None),
            (35, "Budi, Sari & Andi each lock 10 XLM", "ok", "9d8df6bbdf9640e45011074be79f4f5281be38ba"),
            (40, "Budi tries an early refund → rejected by protocol", "rej", None),
            (44, "Organizer claims all 30 XLM in 1 transaction", "ok", "7e071a3addcce4a8d23fcba0e7e576a31c2a3106"),
            (47.5, "Escrow empty. Claim unlocks only at full target (all-or-refund)", "ok", None),
        ]
        y = 215
        for at, label, state, h in steps:
            y = check_row(d, 90, y, label, state if t >= at else "wait", h if t >= at else None)
        caption(d, "One click runs this live on testnet — every hash printed, verifiable on stellar.expert.")
    elif t < 64:  # judge pool B
        text_block(d, 70, 132, "Judge mode — Pool B: target missed", B(42), INK, 1140)
        steps = [
            (50, "Dedi locks 10 XLM, deadline in ~48 seconds", "ok", "587726129393c475bc822ceae93686cf04d3256"),
            (54, "Deadline passes…", "ok", None),
            (57, "Organizer tries a late claim → rejected by protocol", "rej", None),
            (60.5, "Dedi refunds his own 10 XLM — no approval needed", "ok", "30d2220727af64c7531dacf8304c357b36dd8b9"),
        ]
        y = 230
        for at, label, state, h in steps:
            y = check_row(d, 90, y, label, state if t >= at else "wait", h if t >= at else None)
        caption(d, "Both paths proven in 59 seconds, concurrently, in one click.")
    elif t < 78:  # USDC + Freighter
        text_block(d, 70, 132, "XLM or USDC. Demo account or your wallet.", B(42), INK, 1140, 1.15)
        cards = [
            ("USDC testnet (Circle)", "Demo pay = 1 atomic tx: trustline + DEX swap XLM→USDC + escrow lock. Proven live: 2 USDC locked and claimed.", "edce893cb8a721cb284051449a003200bcf299c"),
            ("Freighter connect", "Pay, claim and refund signed in the extension. Testnet-only guard — it refuses to sign mainnet.", None),
            ("Pool-id matching", "Each pool fingerprints its deadline second + payment memo, so pools never cross-match.", None),
        ]
        for i, (title, body, h) in enumerate(cards):
            x = 70 + i * 390
            d.rounded_rectangle([x, 240, x + 360, 540], 16, fill=CARD, outline=INK, width=3)
            text_block(d, x + 24, 262, title, B(25), INK, 315, 1.2)
            text_block(d, x + 24, 340, body, R(20), MUTED, 315, 1.35)
            if h: d.text((x + 24, 492), h[:30] + "…", font=M(15), fill=DAUN)
        caption(d, "Stablecoin settlement for real bills — mechanism is asset-agnostic.")
    else:  # proof + CTA
        text_block(d, 70, 132, "Proof, not promises", B(48), INK, 1140)
        stats = [("59s", "judge mode, both paths live"), ("30/30", "unit tests + CI on every push"),
                 ("0", "backend · database · API keys"), ("2", "protocol rejections asserted")]
        for i, (big, small) in enumerate(stats):
            x = 70 + i * 295
            d.rounded_rectangle([x, 235, x + 265, 400], 16, fill=CARD, outline=INK, width=3)
            d.text((x + 24, 255), big, font=B(52), fill=SAMBAL)
            text_block(d, x + 24, 330, small, R(19), MUTED, 220, 1.3)
        text_block(d, 70, 445, "Try it:  0x36bit.github.io/patungan", B(30), INK, 1140)
        text_block(d, 70, 495, "Code:  github.com/0x36bit/patungan   ·   npm run judge   ·   npm run usdc-proof", M(21), MUTED, 1140)
        caption(d, "Patungan — split the bill. The protocol enforces the deadline.")
    return img

CAPTIONS = [
    (0, 9, "Patungan removes the organizer from custody — completely."),
    (9, 20, "No server. No custodian. op_cannot_claim guards both sides of the deadline."),
    (20, 32, "The pool lives in the URL. Money state comes from Horizon — anyone can verify."),
    (32, 50, "Judge mode Pool A: shares lock, early refund rejected, organizer claims 30 XLM in 1 tx."),
    (50, 64, "Judge mode Pool B: deadline missed, late claim rejected, payer refunds themselves."),
    (64, 78, "USDC testnet settlement and Freighter signing, with pool-id matching."),
    (78, 90, "Patungan — split the bill. The protocol enforces the deadline."),
]

def srt_time(s):
    return f"00:{int(s)//60:02d}:{int(s)%60:02d},000"

def main():
    poster = scene(4.0)
    poster.save(OUT / "patungan-demo-poster.png")
    with open(OUT / "patungan-demo-90s.srt", "w") as f:
        for i, (a, b, text) in enumerate(CAPTIONS, 1):
            f.write(f"{i}\n{srt_time(a)} --> {srt_time(b)}\n{text}\n\n")
    proc = subprocess.Popen(
        ["ffmpeg", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
         "-r", str(FPS), "-i", "-", "-f", "lavfi", "-i",
         "sine=frequency=196:sample_rate=44100", "-t", str(DUR),
         "-filter:a", "volume=0.015,afade=t=in:st=0:d=2,afade=t=out:st=87:d=3",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-preset", "medium",
         "-c:a", "aac", "-shortest", str(OUT / "patungan-demo-90s.mp4")],
        stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    for frame in range(FPS * DUR):
        proc.stdin.write(scene(frame / FPS).tobytes())
        if frame % (FPS * 10) == 0:
            print(f"{frame // FPS}s", flush=True)
    proc.stdin.close()
    proc.wait()
    if proc.returncode != 0:
        sys.exit("ffmpeg failed")
    print("done:", OUT / "patungan-demo-90s.mp4")

if __name__ == "__main__":
    main()
