#!/usr/bin/env python3
"""
Read-only backfill tool for qq-companion-bot v1.15.0+ usage-ledger.

Scans:
1. Plugin state files (member-state-bot1..4.a.json + archived ghost-fs if present)
2. Cindy local SQLite DB (READ-ONLY URI mode=ro):
   - get_question tool_result JSON inside each QQ member session
   - intact get_status job JSON objects (via json.JSONDecoder.raw_decode)
   - daily_session_usage (exact day-by-day token totals, including archived/deleted sessions)

Only sessions with 100% verified, conflict-free (botId, groupId, senderId) attribution
are included. Writes via Node's StateStore (src/state-store.mjs) for exact SHA-256
dual-copy integrity.

Usage:
  python scripts/backfill-usage.py --dry-run
  python scripts/backfill-usage.py --apply
"""

import argparse
import json
import os
import pathlib
import re
import sqlite3
import subprocess
import sys
import time

ID_RE = re.compile(r'^[A-Za-z0-9_-]{4,160}$')
MAX_DAILY_KEYS = 62
MAX_MONTHLY_KEYS = 24


def find_default_paths():
    appdata = pathlib.Path(os.environ.get('APPDATA', ''))
    cindy_root = appdata / 'Cindy'
    dbs = sorted(cindy_root.glob('cindy-*.db'), key=lambda p: p.stat().st_mtime, reverse=True)
    db_path = dbs[0] if dbs else None
    owners_root = cindy_root / 'owners'
    fs_dir = None
    kv_path = None
    if owners_root.exists():
        for owner_dir in sorted(owners_root.iterdir()):
            cand = owner_dir / 'ghost-fs' / '_ns__local__qq-companion-bot'
            if cand.exists() and (cand / 'member-sources.a.json').exists():
                fs_dir = cand
                kv_path = owner_dir / 'ghost-kv' / '_ns__local__qq-companion-bot.json'
                break
    return db_path, fs_dir, kv_path


def iter_embedded_json_objects(text, markers, decoder):
    for marker in markers:
        pos = 0
        while True:
            idx = text.find(marker, pos)
            if idx < 0:
                break
            try:
                obj, end = decoder.raw_decode(text, idx)
                if isinstance(obj, dict):
                    yield obj
                pos = max(idx + 1, end)
            except Exception:
                pos = idx + 1


def prune_map_keys(obj, max_keys):
    if len(obj) <= max_keys:
        return obj
    keys = sorted(obj.keys())
    for k in keys[: len(keys) - max_keys]:
        del obj[k]
    return obj


def collect_backfill(db_path: pathlib.Path, fs_dir: pathlib.Path, kv_path: pathlib.Path | None):
    kv = json.loads(kv_path.read_text('utf-8')) if kv_path and kv_path.exists() else {}
    configured_groups = {}
    for b in kv.get('bots', []):
        for g in b.get('groups', []):
            configured_groups[g['groupOpenid']] = b['id']

    sources_file = fs_dir / 'member-sources.a.json'
    if not sources_file.exists():
        raise SystemExit(f'Missing {sources_file}')
    sources = set(json.loads(sources_file.read_text('utf-8'))['payload']['sessionIds'])

    owners = {}
    conflicts = []

    def record(tid, bot_id, chat_type, group_id, sender_id, src):
        if tid not in sources or not isinstance(sender_id, str) or not ID_RE.match(sender_id):
            return
        ct = 'c2c' if chat_type == 'c2c' else 'group'
        if ct == 'group' and (not isinstance(group_id, str) or not ID_RE.match(group_id)):
            return
        bid = bot_id if bot_id in ('bot1', 'bot2', 'bot3', 'bot4') else configured_groups.get(group_id, 'bot1')
        val = {
            'botId': bid,
            'chatType': ct,
            'groupId': None if ct == 'c2c' else group_id,
            'senderId': sender_id,
            'source': src,
        }
        if tid in owners:
            prev = owners[tid]
            if (prev['chatType'], prev['groupId'], prev['senderId']) != (val['chatType'], val['groupId'], val['senderId']):
                conflicts.append((tid, prev, val))
            return
        owners[tid] = val

    # 1. Current plugin state files
    for bot_id in ('bot1', 'bot2', 'bot3', 'bot4'):
        p = fs_dir / f'member-state-{bot_id}.a.json'
        if not p.exists():
            continue
        payload = json.loads(p.read_text('utf-8'))['payload']
        for item in (payload.get('histories') or []) + (payload.get('jobs') or []):
            record(item.get('taskId'), bot_id, item.get('chatType', 'group'), item.get('groupId'), item.get('senderId'), 'current-state')

    # 2. Archived ghost-fs siblings (if any)
    ghost_fs_root = fs_dir.parent
    for arch in sorted(ghost_fs_root.glob('arch_*')):
        for p in list(arch.glob('member-state-bot*.a.json')) + list(arch.glob('bridge-state*.json')):
            try:
                raw = json.loads(p.read_text('utf-8'))
                payload = raw.get('payload', raw)
                m = re.search(r'(bot[1-4])', p.name)
                bid = m.group(1) if m else 'bot1'
                for item in (payload.get('histories') or []) + (payload.get('jobs') or []):
                    record(item.get('taskId'), bid, item.get('chatType', 'group'), item.get('groupId'), item.get('senderId'), f'arch:{arch.name}')
            except Exception:
                pass

    # 3. Read-only scan of Cindy SQLite DB
    uri = 'file:///' + str(db_path).replace('\\', '/') + '?mode=ro'
    conn = sqlite3.connect(uri, uri=True, timeout=15)
    cur = conn.cursor()
    decoder = json.JSONDecoder()

    rows = cur.execute("""
        SELECT session_id, role, content, agent_meta FROM messages
        WHERE (content LIKE '%senderId%' OR content LIKE '%sender_id%' OR content LIKE '%"channel":"c2c"%')
           OR (agent_meta LIKE '%senderId%' OR agent_meta LIKE '%sender_id%')
    """).fetchall()

    for m_sid, role, content, meta in rows:
        for text in (content, meta):
            if not text:
                continue
            for obj in iter_embedded_json_objects(text, ['{"id":"qq:', '{"id": "qq:'], decoder):
                tid = obj.get('taskId')
                if isinstance(tid, str) and tid in sources and obj.get('senderId'):
                    record(tid, None, obj.get('chatType', 'group'), obj.get('groupId'), obj['senderId'], 'get_status-job')
            if m_sid in sources:
                for obj in iter_embedded_json_objects(text, ['{"request_id":"qq:', '{"request_id": "qq:'], decoder):
                    if obj.get('channel') == 'c2c' and obj.get('sender_id'):
                        record(m_sid, obj.get('bot_id'), 'c2c', None, obj['sender_id'], 'user-c2c')
                    elif obj.get('chat_type') == 'c2c' and obj.get('sender_id'):
                        record(m_sid, None, 'c2c', None, obj['sender_id'], 'get_question-c2c')
                    elif obj.get('group_id') and obj.get('sender_id'):
                        record(m_sid, None, 'group', obj['group_id'], obj['sender_id'], 'get_question')

    # Exclude any conflicted session IDs (fail closed on ambiguity)
    conflict_ids = {c[0] for c in conflicts}
    group_owners = {
        tid: info for tid, info in owners.items()
        if tid not in conflict_ids and info['chatType'] != 'c2c' and info.get('groupId')
    }

    now_ms = int(time.time() * 1000)
    ledger_owners = {}
    members = {}
    by_status = {}
    by_source = {}
    grand_total = 0

    for tid, info in sorted(group_owners.items()):
        by_source[info['source']] = by_source.get(info['source'], 0) + 1
        srow = cur.execute('SELECT status, created_at, updated_at FROM sessions WHERE id = ?', (tid,)).fetchone()
        status = srow[0] if srow else 'missing'
        by_status[status] = by_status.get(status, 0) + 1
        bound_at = int(srow[1]) if srow and isinstance(srow[1], int) and srow[1] >= 0 else now_ms
        ledger_owners[tid] = {
            'botId': info['botId'],
            'groupId': info['groupId'],
            'senderId': info['senderId'],
            'boundAt': bound_at,
        }
        dsu_rows = cur.execute('SELECT day, tokens, updated_at FROM daily_session_usage WHERE session_id = ?', (tid,)).fetchall()
        mkey = f"{info['botId']}:{info['groupId']}:{info['senderId']}"
        rec = members.get(mkey)
        if not rec:
            rec = {
                'botId': info['botId'],
                'groupId': info['groupId'],
                'senderId': info['senderId'],
                'total': 0,
                'daily': {},
                'monthly': {},
                'updatedAt': 0,
            }
            members[mkey] = rec
        for day, tok, upd in dsu_rows:
            if not day or not isinstance(tok, int) or tok <= 0:
                continue
            rec['total'] += tok
            rec['daily'][day] = rec['daily'].get(day, 0) + tok
            month = day[:7]
            rec['monthly'][month] = rec['monthly'].get(month, 0) + tok
            if isinstance(upd, int) and upd > rec['updatedAt']:
                rec['updatedAt'] = upd
            grand_total += tok

    # Remove 0-token placeholder member records (keep their session in owners so future turns count!)
    members = {k: v for k, v in members.items() if v['total'] > 0}
    for rec in members.values():
        prune_map_keys(rec['daily'], MAX_DAILY_KEYS)
        prune_map_keys(rec['monthly'], MAX_MONTHLY_KEYS)
        if rec['updatedAt'] <= 0:
            rec['updatedAt'] = now_ms

    conn.close()
    payload = {
        'schema': 1,
        'owners': ledger_owners,
        'members': members,
        'names': {},
    }
    stats = {
        'sources_total': len(sources),
        'attributed_group_sessions': len(group_owners),
        'c2c_sessions': sum(1 for v in owners.values() if v['chatType'] == 'c2c'),
        'unmapped_sessions': len(sources) - len(owners),
        'conflicts': len(conflicts),
        'by_source': by_source,
        'by_status': by_status,
        'members_with_usage': len(members),
        'grand_total_tokens': grand_total,
    }
    return payload, stats


def write_via_state_store(fs_dir: pathlib.Path, payload: dict, force: bool):
    ledger_a = fs_dir / 'usage-ledger.a.json'
    if ledger_a.exists() and not force:
        raise SystemExit(f'{ledger_a} already exists; refusing to overwrite without --force.')
    repo_root = pathlib.Path(__file__).resolve().parent.parent
    node_code = """
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { StateStore } from './src/state-store.mjs';
import { UsageLedger } from './src/usage-ledger.mjs';

const fsDir = process.argv[1];
const payload = JSON.parse(readFileSync(0, 'utf8'));
const io = {
  read: async p => {
    try { return await fs.readFile(path.join(fsDir, p), 'utf8'); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  },
  write: async (p, content) => { await fs.writeFile(path.join(fsDir, p), content, 'utf8'); },
};
const store = new StateStore(io, 'usage-ledger');
await store.write(payload);

// Read back and validate through the real UsageLedger + StateStore
const verifyStore = new StateStore(io, 'usage-ledger');
const ledger = new UsageLedger({ read: () => verifyStore.read(), write: d => verifyStore.write(d) });
await ledger.init();
const bots = [...new Set(Object.values(ledger.data.members).map(m => m.botId))];
const verified = {
  owners: Object.keys(ledger.data.owners).length,
  members: Object.keys(ledger.data.members).length,
  total_tokens: Object.values(ledger.data.members).reduce((s, m) => s + m.total, 0),
  bots,
};
console.log(JSON.stringify(verified));
"""
    proc = subprocess.run(
        ['node', '--input-type=module', '-e', node_code, str(fs_dir)],
        cwd=str(repo_root),
        input=json.dumps(payload, ensure_ascii=False),
        text=True,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        raise SystemExit(f'Node StateStore write failed:\n{proc.stderr}')
    return json.loads(proc.stdout.strip())


def main():
    parser = argparse.ArgumentParser(description='Backfill verified QQ group token usage into usage-ledger')
    parser.add_argument('--db', type=pathlib.Path, help='Path to Cindy SQLite DB (read-only)')
    parser.add_argument('--fs-dir', type=pathlib.Path, help='Path to qq-companion-bot ghost-fs directory')
    parser.add_argument('--kv', type=pathlib.Path, help='Path to qq-companion-bot ghost-kv JSON')
    parser.add_argument('--apply', action='store_true', help='Write usage-ledger.a.json/.b.json via StateStore')
    parser.add_argument('--force', action='store_true', help='Allow overwriting existing usage-ledger files')
    args = parser.parse_args()

    def_db, def_fs, def_kv = find_default_paths()
    db_path = args.db or def_db
    fs_dir = args.fs_dir or def_fs
    kv_path = args.kv or def_kv
    if not db_path or not db_path.exists():
        raise SystemExit('Could not locate Cindy SQLite DB; pass --db explicitly.')
    if not fs_dir or not fs_dir.exists():
        raise SystemExit('Could not locate qq-companion-bot ghost-fs directory; pass --fs-dir explicitly.')

    payload, stats = collect_backfill(db_path, fs_dir, kv_path)
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    if not args.apply:
        print('(dry-run; pass --apply to write usage-ledger)')
        return
    verified = write_via_state_store(fs_dir, payload, force=args.force)
    print('StateStore verified readback:', json.dumps(verified, ensure_ascii=False))


if __name__ == '__main__':
    main()
