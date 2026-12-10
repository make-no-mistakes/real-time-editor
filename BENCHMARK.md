# Reproducible synchronization benchmark

## Run

```powershell
npm ci
npm run benchmark
```

Parameters (environment variables): `CLIENTS` (2..10, default 3),
`DOCUMENT_CHARS` (0..50,000, default 10,000), `EDITS_PER_SECOND` (1..100,
aggregate, default 20), `DURATION_SECONDS` (1..60, default 5).
This is the required small baseline benchmark, not an optional load-testing
or optimization project.

## Measurement method

The script starts real WebSocket connections using the application provider and
a real temporary on-disk SQLite database. SQLite uses DELETE journaling and
FULL synchronous commits. Clients start from 10,000 ASCII characters and
synchronize before timing. A round-robin writer inserts a unique eight-character
marker at a scheduled aggregate rate. Each marker is one CRDT transaction.

Convergence latency starts immediately before the local insertion and ends when
all replicas' Y.Text values contain that marker. ACK latency ends when the
writer's pending count proves the corresponding sequence was acknowledged
after persistence. Both use `performance.now()` in the same process, avoiding
cross-machine clock skew. Percentiles use nearest-rank selection. No warm-up
samples are discarded.

The run fails if any marker is unobserved/unacknowledged, replicas differ, or the
stored document differs. The database is removed after the run. The report
includes elapsed time and achieved rate, so scheduling drift is visible.

## Measured baseline

Run: **2026-12-10T07:16:23.254Z**.

| Parameter | Value |
| --- | --- |
| Node | v24.24.0 |
| OS | Windows 10.0.26300 |
| CPU | AMD Ryzen 7 PRO 7840U |
| Clients | 3 |
| Initial / final characters | 10,000 / 10,800 |
| Insertions / payload | 100 / 8 characters each |
| Target / achieved aggregate rate | 20 / 20.10 edits per second |
| Planned duration / measured elapsed | 5 seconds / 4,973.90 ms |
| Replicas and stored state identical | Yes |

| Latency (ms) | p50 | p95 | p99 | max |
| --- | ---: | ---: | ---: | ---: |
| All-replica convergence | 6.25 | 7.93 | 8.75 | 12.56 |
| Persistence acknowledgement | 6.29 | 8.01 | 8.80 | 12.62 |

The first edit is scheduled at time zero and the last at 4.95 seconds; final ACKs
arrive afterward, explaining elapsed time slightly below five seconds.

## Limits

This is a **loopback, same-process** measurement on a development laptop.
It includes encoding, WebSocket delivery, application scheduling and local disk
commits, but not WAN latency, independent browser event loops or Azure VM
performance. It is not a capacity limit, stress test, production SLO or proof
of multi-region scalability. Concurrent delete/offline correctness is covered
by tests; the benchmark workload itself is insert-only. Reruns vary with machine
and filesystem activity.

## Release 2 regression run

Run: **2026-12-10T07:53:15.064Z**, with the same machine, Node version, parameters
and measurement method as the baseline above. This checks that the usability
release preserves the synchronization path; it is not an optimization claim.

- 3 clients; 10,000 initial / 10,800 final characters; 100 eight-character edits.
- Target 20 aggregate edits/second; achieved **20.14**.
- Elapsed **4,965.82 ms**; replicas and stored state identical.

| Latency (ms) | p50 | p95 | p99 | max |
| --- | ---: | ---: | ---: | ---: |
| All-replica convergence | 6.76 | 8.49 | 9.80 | 24.92 |
| Persistence acknowledgement | 6.84 | 8.57 | 9.86 | 24.99 |

These remain laptop loopback measurements, not live Azure/WAN latency.
