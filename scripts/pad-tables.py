"""Turns a Claude Docs markdown export into the form docs/*.md keep: tables padded into aligned
columns, and links into this repo's docs made relative. Pictures export as a placeholder line;
keep the repo's own lines for them by hand.

Usage: python3 scripts/pad-tables.py <export.md> <out.md>
"""
import sys


def cells(line):
    return [c.strip() for c in line.strip()[1:-1].split(' | ')] if line.strip() != '|' else []


def pad(block):
    rows = [cells(l) for l in block]
    widths = [max(len(r[i]) if i < len(r) else 0 for r in rows if not set(''.join(r)) <= set('-')) for i in range(len(rows[0]))]
    widths = [max(w, 3) for w in widths]
    out = []
    for r in rows:
        if r and set(''.join(r)) <= set('-'):
            out.append('|' + '|'.join('-' * (w + 2) for w in widths) + '|')
        else:
            out.append('| ' + ' | '.join(c.ljust(w) for c, w in zip(r, widths)) + ' |')
    return out


def main(src, dst):
    text = open(src, encoding='utf-8').read().replace('https://github.com/pikalaw/travel-tabletop-v3/blob/main/docs/', './')
    lines = text.split('\n')
    out, block = [], []
    for l in lines + ['']:
        if l.startswith('|'):
            block.append(l)
            continue
        if block:
            out += pad(block)
            block = []
        out.append(l)
    open(dst, 'w', encoding='utf-8').write('\n'.join(out[:-1]))


main(*sys.argv[1:])
