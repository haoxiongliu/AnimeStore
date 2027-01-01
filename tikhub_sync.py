"""User-triggered TikHub lookup. Only public BV numbers and part metadata leave/enter the library."""
import importlib
import json
import os
import queue
import re
import tempfile
import threading
import sys
import webbrowser
from pathlib import Path
from contextlib import contextmanager
import requests
import build_catalog as catalog
sys.path.insert(0,str(Path.home()/'.agents'/'tools'))
import tikhub_vault as vault
sys.path.pop(0)

URL = 'https://api.tikhub.io/api/v1/bilibili/web/fetch_video_parts'
CACHE = catalog.data / 'tikhub_parts'


class LookupFailure(Exception):
    pass


def check_code(code):
    if str(code) in ('200', '0'):
        return
    message = {'401':'密钥无效或已过期', '402':'请检查余额', '403':'请检查接口权限或余额',
               '429':'请求受到限流，请稍后再试', '-412':'上游限制访问，请稍后再试',
               '-404':'投稿已失效或无法查看', '422':'请核对接口参数'}
    number = str(code) if re.fullmatch('-?[0-9]{1,6}', str(code)) else '?'
    raise LookupFailure(f'接口返回 {number}，{message.get(number, "请在 TikHub 控制台核对记录")}')


def normalize(value, bv):
    for _ in range(6):
        if not isinstance(value, dict):
            break
        check_code(value.get('code', 0))
        if value.get('bvid', value.get('bv_id', bv)) != bv:
            raise LookupFailure('返回的 BV 号不匹配')
        value = next((value[k] for k in ('pages','list','data','result') if value.get(k)), None)
    if not isinstance(value, list) or not value:
        raise LookupFailure('没有找到有效分 P 列表')
    parts = []
    for p in value:
        if not isinstance(p, dict) or p.get('bvid', bv) != bv:
            raise LookupFailure('分 P 格式不符')
        page, cid = str(p.get('page','')), str(p.get('cid',''))
        label = p.get('part', p.get('title'))
        if not (re.fullmatch('[1-9][0-9]{0,4}', page) and re.fullmatch('[1-9][0-9]{0,15}', cid)
                and int(cid) < 2**53 and isinstance(label, str) and label.strip()):
            raise LookupFailure('分 P 的序号、CID 或标题无效')
        parts.append(dict(page=int(page), cid=int(cid), part=label.strip()[:256]))
    parts.sort(key=lambda p:p['page'])
    if any(p['page'] != n for n,p in enumerate(parts,1)) or len(set(p['cid'] for p in parts)) != len(parts):
        raise LookupFailure('分 P 编号不连续或有重复')
    return parts


def fetch(bv, key):
    try:
        response = requests.get(URL, params={'bv_id':bv}, headers={'Authorization':'Bearer '+key},
                                timeout=(6,20), allow_redirects=False)
        check_code(response.status_code)
        return normalize(response.json(), bv)
    except (ValueError, requests.RequestException):
        raise LookupFailure('网络异常或响应无法解析，请检查 TikHub 调用记录') from None


def store_parts(bv, parts):
    with tempfile.NamedTemporaryFile('w', dir=CACHE, encoding='utf8', delete=False) as tmp:
        json.dump(parts, tmp, ensure_ascii=False)
    try:
        os.replace(tmp.name, CACHE / (bv+'.json'))
    finally:
        Path(tmp.name).unlink(missing_ok=True)


@contextmanager
def exclusive():
    import msvcrt
    CACHE.mkdir(exist_ok=True)
    with (CACHE / '.lock').open('a+b') as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise LookupFailure('已有同步正在运行') from None
        try:
            yield
        finally:
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


def candidates():
    return sorted(catalog.pending, key=lambda bv:(not catalog.pending[bv].get('recheck'), -catalog.pending[bv]['date']))


def refresh():
    importlib.reload(catalog)
    catalog.publish()


def synchronize(key, selected, stop, notify):
    done = 0
    with exclusive():
        refresh()
        old = sum(len(g['parts']) for g in catalog.groups)
        try:
            for index, bv in enumerate(selected):
                if bv not in catalog.pending:
                    continue
                if stop.is_set() or (done and stop.wait(1.1)):
                    break
                notify(f'{index+1}/{len(selected)}  {catalog.pending[bv]["title"][:30]}')
                parts = fetch(bv, key)
                store_parts(bv, parts)
                done += 1
        finally:
            if done:
                refresh()
        delta = sum(len(g['parts']) for g in catalog.groups) - old
        return f'{"已停止" if stop.is_set() else "完成"}，已核对 {done} 个投稿，片库条目变化 {delta:+d}。刷新 AnimeStore 即可查看。'


def valid_key(key):
    return bool(key) and key.isascii() and key.isprintable() and ' ' not in key and len(key)<=2560


def command():
    """A caller can request a bounded sync without seeing or passing the token."""
    import argparse
    parser = argparse.ArgumentParser()
    action=parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--sync',choices=['one','autumn','all'])
    action.add_argument('--status',action='store_true')
    parser.add_argument('--limit',type=int)
    args=parser.parse_args()
    items=candidates()
    autumn=[bv for bv in items if catalog.pending[bv]['season']=='2026-10']
    try:
        if not args.sync:
            print('已保存密钥' if vault.load(presence_only=True) else '未保存密钥')
            print(f'待核对 {len(items)} 个投稿，其中秋季 {len(autumn)} 个。未请求接口。')
            return 0
        selection={'one':items[:1],'autumn':autumn,'all':items}[args.sync]
        if args.limit is not None:
            if args.limit<1:
                parser.error('limit must be positive')
            selection=selection[:args.limit]
        if not selection:
            print('没有待核对的投稿。')
            return 0
        key=vault.load()
        if not valid_key(key):
            print('请先在 AnimeStore - TikHub 窗口保存密钥。未请求接口。')
            return 1
        print(synchronize(key,selection,threading.Event(),print))
        return 0
    except LookupFailure as exc:
        print(f'同步已停止。{exc}。')
    except Exception:
        print('同步已停止，请检查 Windows 凭据和本地目录权限。')
    return 1


def window(root):
    import tkinter as tk
    from tkinter import ttk,messagebox
    root.title('AnimeStore · TikHub 分 P 同步')
    root.resizable(False,False)
    frame = ttk.Frame(root, padding=22)
    frame.grid()
    ttk.Label(frame,text='补全 KAYGEZ 分集',font=('Microsoft YaHei UI',16,'bold')).grid(row=0,column=0,sticky='w')
    ttk.Button(frame,text='获取 API Key ↗',command=lambda:webbrowser.open('https://user.tikhub.io/dashboard/api')).grid(row=0,column=1,sticky='e')
    stats = tk.StringVar()
    ttk.Label(frame,textvariable=stats).grid(row=1,column=0,columnspan=2,sticky='w',pady=10)
    hint=tk.StringVar()
    ttk.Label(frame,textvariable=hint).grid(row=2,column=0,columnspan=2,sticky='w')
    fields=ttk.Frame(frame)
    fields.grid(row=3,column=0,columnspan=2,sticky='ew',pady=(5,10))
    secret = ttk.Entry(fields,show='•',width=32,exportselection=False)
    secret.pack(side='left',fill='x',expand=True)
    ttk.Label(frame,text='每个投稿最多请求一次，按 TikHub 账单计费。已有结果自动跳过。\n仅查询公开分 P，不传本地文件，不下载视频。').grid(row=4,column=0,columnspan=2,sticky='w')
    buttons = ttk.Frame(frame)
    buttons.grid(row=5,column=0,columnspan=2,sticky='ew',pady=12)
    status = tk.StringVar(value='建议先查 1 个，确认结果和费用后再批量同步。')
    ttk.Label(frame,textvariable=status,wraplength=440,width=62,justify='left').grid(row=6,column=0,columnspan=2,sticky='w')
    events, stop = queue.Queue(), threading.Event()
    running = closing = False

    def save_key():
        key=secret.get().strip().removeprefix('Bearer ').strip()
        if not valid_key(key):
            status.set('请先填写 TikHub API Key。')
            return
        try:
            vault.save(key)
        except (OSError,ValueError):
            status.set('Windows 凭据保存失败。请检查当前账户权限。')
            return
        secret.delete(0,'end')
        status.set('已保存到 Windows 凭据管理器 · AnimeStore/TikHub。未调用接口。')
        update()

    def forget_key():
        if not messagebox.askyesno('删除共享密钥','删除 Windows 凭据 AnimeStore/TikHub？本机其他使用此凭据的项目也将无法调用。已同步的分集会保留。',parent=root):
            return
        try:
            vault.forget()
        except OSError:
            status.set('无法删除凭据，请检查当前账户权限。')
            return
        secret.delete(0,'end')
        status.set('已删除本机凭据。TikHub 账户里的密钥仍然有效。')
        update()

    remember=ttk.Button(fields,text='保存密钥',command=save_key)
    remember.pack(side='left',padx=6)
    forget=ttk.Button(fields,text='删除密钥',command=forget_key)
    forget.pack(side='left')

    def work(key, items):
        try:
            result = synchronize(key,items,stop,lambda text:events.put((False,text)))
        except LookupFailure as exc:
            result = f'已停止。{exc}。已成功的查询会保留。'
        except Exception:
            result = '已停止。请检查片库和本地缓存目录的读写权限。'
        events.put((True,result))

    def start(items):
        nonlocal running
        if secret.get().strip():
            status.set('请先保存新密钥，或清空输入框以使用已保存的凭据。')
            return
        try:
            key=vault.load()
        except (OSError,ValueError):
            status.set('无法读取已保存的凭据，请重新保存。')
            return
        if not valid_key(key):
            status.set('请填写 TikHub API Key 并点击保存密钥。')
            return
        if running or not items:
            return
        running = True
        stop.clear()
        update()
        threading.Thread(target=work,args=(key,items)).start()
        root.after(100,poll)

    def poll():
        nonlocal running
        while not events.empty():
            end, msg = events.get()
            status.set(msg)
            if end:
                running = False
                if closing:
                    root.destroy()
                    return
                update()
                return
        root.after(100,poll)

    def close():
        nonlocal closing
        if running:
            closing = True
            stop.set()
            status.set('等待当前查询完成并保存，再关闭窗口…')
        else:
            root.destroy()

    def update():
        items = candidates()
        autumn = [bv for bv in items if catalog.pending[bv]['season']=='2026-10']
        stats.set(f'待核对 {len(items)} 个投稿，其中 2026 秋季 {len(autumn)} 个。优先核对秋季。')
        secret.configure(state='disabled' if running else 'normal')
        try:
            saved=vault.load(presence_only=True)
            hint.set('本机共享密钥已保存 · 留空即可复用，更换将影响使用此凭据的所有项目' if saved else 'TikHub API Key · 保存后可在这台电脑的当前 Windows 账户下跨项目复用')
        except OSError:
            saved=False
            hint.set('暂时无法访问 Windows 凭据管理器')
        remember.configure(state='disabled' if running else 'normal',text='更换密钥' if saved else '保存密钥')
        forget.configure(state='normal' if saved and not running else 'disabled')
        for b in buttons.winfo_children():
            b.destroy()
        for label,batch in [('先查 1 个',items[:1]),(f'只查秋季 ({len(autumn)})',autumn),(f'查全部 ({len(items)})',items)]:
            ttk.Button(buttons,text=label,command=lambda subset=batch:start(subset),
                       state='disabled' if running or not batch else 'normal').pack(side='left',padx=(0,7))
        ttk.Button(buttons,text='停止',command=stop.set,state='normal' if running else 'disabled').pack(side='right')

    root.protocol('WM_DELETE_WINDOW',close)
    update()


if __name__=='__main__':
    import sys
    if len(sys.argv)>1 and '--check' not in sys.argv:
        raise SystemExit(command())
    import tkinter as tk
    root = tk.Tk()
    root.withdraw()
    window(root)
    if '--check' in sys.argv:
        root.update_idletasks()
        root.destroy()
        print('UI OK, pending:',len(candidates()))
    else:
        root.deiconify()
        root.mainloop()
