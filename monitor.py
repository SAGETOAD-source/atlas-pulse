import os, time, psutil, bson
import matplotlib.pyplot as plt
from collections import deque
from pymongo import MongoClient
from config import MONGO_URI

col = MongoClient(MONGO_URI).udb_assignment.readings
doc_size = len(bson.encode(col.find_one() or {"payload": "x" * 600}))

titles = ["Script memory (MB)", "PC upload (KB/s)",
          "PC download (KB/s)", "Inserts per second"]
data = [deque([0] * 60, maxlen=60) for _ in titles]
fig, axes = plt.subplots(4, 1, figsize=(9, 8))
lines = []
for ax, title, d in zip(axes, titles, data):
    ax.set_title(title)
    lines.append(ax.plot(list(d))[0])
plt.tight_layout()
plt.show(block=False)

net = psutil.net_io_counters()
count = col.estimated_document_count()
last = time.time()

while plt.fignum_exists(fig.number):
    plt.pause(2)
    scripts = []
    for p in psutil.process_iter(["pid", "cmdline", "memory_info"]):
        names = [os.path.basename(a) for a in p.info["cmdline"] or []]
        for s in ("generator.py", "puller.py", "gauge_updater.py", "launcher.py"):
            if s in names and p.info["memory_info"]:
                scripts.append((p.info["pid"], s, p.info["memory_info"].rss / 1024**2))

    now, n, c = time.time(), psutil.net_io_counters(), col.estimated_document_count()
    dt = now - last
    rate = max(c - count, 0) / dt
    values = [sum(m for *_, m in scripts),
              (n.bytes_sent - net.bytes_sent) / 1024 / dt,
              (n.bytes_recv - net.bytes_recv) / 1024 / dt,
              rate]
    net, count, last = n, c, now

    gens = sum(s == "generator.py" for _, s, _ in scripts)
    each = rate * doc_size / 1024 / gens if gens else 0
    os.system("cls" if os.name == "nt" else "clear")
    print("PID      SCRIPT              MEMORY    EST. UPLOAD")
    for pid, s, m in scripts:
        up = f"{each:.1f} KB/s" if s == "generator.py" else "-"
        print(f"{pid:<8} {s:<18} {m:6.1f} MB   {up}")

    for ax, line, d, v in zip(axes, lines, data, values):
        d.append(v)
        line.set_ydata(list(d))
        ax.relim()
        ax.autoscale_view()