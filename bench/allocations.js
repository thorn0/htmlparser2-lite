const { GCProfiler, getHeapStatistics } = require("node:v8");

// Estimate allocation volume from the change in live heap plus the bytes
// reclaimed during the batch. Read the end size before materializing the log.
module.exports = (fn, iterations) => {
  const profiler = new GCProfiler();
  let sum = 0;
  let bytes;
  let statistics;
  profiler.start();
  try {
    const start = getHeapStatistics().used_heap_size;
    for (let i = 0; i < iterations; i++) sum += fn();
    bytes = getHeapStatistics().used_heap_size - start;
  } finally {
    statistics = profiler.stop().statistics;
  }
  if (!Number.isFinite(sum)) throw Error("Invalid allocation checksum");
  for (const { beforeGC, afterGC } of statistics) {
    bytes +=
      beforeGC.heapStatistics.usedHeapSize -
      afterGC.heapStatistics.usedHeapSize;
  }
  return bytes;
};
