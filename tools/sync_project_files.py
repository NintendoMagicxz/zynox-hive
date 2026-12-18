#!/usr/bin/env python3
"""Copy new/changed Nintendia work from the Claude project folder into nintendia/.

Used by the daily cloud task. Rules: skip uploads/, videos, decks, zips,
preview images and anything over 3 MB, so the repo stays small.
Usage: python3 tools/sync_project_files.py [/mnt/project-files] [nintendia]
"""
import filecmp, os, shutil, sys

SRC = sys.argv[1] if len(sys.argv) > 1 else "/mnt/project-files"
DST = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "..", "nintendia")
SKIP_DIRS = {"uploads", ".git"}
SKIP_EXT = {".mp4", ".mov", ".pptx", ".zip", ".mp3", ".wav"}
MAX_BYTES = 3 * 1024 * 1024

changed = []
for root, dirs, files in os.walk(SRC):
    dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not d.startswith("."))
    for name in sorted(files):
        src = os.path.join(root, name)
        stem, ext = os.path.splitext(name)
        if ext.lower() in SKIP_EXT or stem.startswith("forhandsvisning") or name.startswith("."):
            continue
        if os.path.getsize(src) > MAX_BYTES:
            continue
        rel = os.path.relpath(src, SRC)
        dst = os.path.join(DST, rel)
        if os.path.exists(dst) and filecmp.cmp(src, dst, shallow=False):
            continue
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
        changed.append(rel)

# Always rebuild the file list the homepage (nintendia/index.html) reads.
import json, time
items = []
for root, dirs, files in os.walk(DST):
    dirs.sort()
    for name in sorted(files):
        rel = os.path.relpath(os.path.join(root, name), DST).replace(os.sep, "/")
        if rel in ("index.html", "innhold.js", "README.md"):
            continue
        items.append(rel)
listing = os.path.join(DST, "innhold.js")
if changed or not os.path.exists(listing):
  with open(listing, "w", encoding="utf-8") as f:
    f.write("// Laget automatisk av tools/sync_project_files.py\n")
    f.write("window.NINTENDIA_FILES = " + json.dumps(items, ensure_ascii=False, indent=0) + ";\n")
    f.write("window.NINTENDIA_UPDATED = " + json.dumps(time.strftime("%Y-%m-%d")) + ";\n")

for rel in changed:
    print(rel)
print(f"{len(changed)} file(s) updated", file=sys.stderr)
