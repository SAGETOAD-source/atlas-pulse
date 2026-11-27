import os, subprocess, sys, time

os.chdir(os.path.dirname(os.path.abspath(__file__)))
quiet = subprocess.DEVNULL
new_window = getattr(subprocess, "CREATE_NEW_CONSOLE", 0)
procs = []

def start(script, **options):
    p = subprocess.Popen([sys.executable, script], **options)
    procs.append(p)
    return p

try:
    monitor = start("monitor.py")                 # graphs + table
    time.sleep(8)                                 # let graphs open
    start("gauge_updater.py", stdout=quiet)       # Atlas gauge
    for _ in range(20):
        start("generator.py", stdout=quiet)       # 20 instances
    start("puller.py", creationflags=new_window)  # own window

    while monitor.poll() is None:
        time.sleep(1)
except KeyboardInterrupt:
    pass
finally:
    for p in procs:
        p.terminate()
    print("Pipeline stopped.")