import subprocess, sys, time

procs = [subprocess.Popen([sys.executable, "generator.py"])
         for _ in range(20)]
print("20 instances running. Press Ctrl+C to stop.")

try:
    while any(p.poll() is None for p in procs):
        time.sleep(1)
except KeyboardInterrupt:
    pass
finally:
    for p in procs:
        p.terminate()
    print("All stopped.")