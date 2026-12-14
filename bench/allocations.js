const { GCProfiler, getHeapStatistics } = require("node:v8");

// Estimate allocation volume from the change in live heap plus the bytes
// reclaimed during the batch. Read the end size before materializing the log.
module.exports = (fn, iterations) => {
  const profiler = new GCProfiler();
  profiler.start();
  const start = getHeapStatistics().used_heap_size;
  let sum = 0;
  for (let i = 0; i < iterations; i++) sum += fn();
  let bytes = getHeapStatistics().used_heap_size - start;
  const { statistics } = profiler.stop();
  for (const { beforeGC, afterGC } of statistics) {
    bytes +=
      beforeGC.heapStatistics.usedHeapSize -
      afterGC.heapStatistics.usedHeapSize;
  }
  if (!Number.isFinite(sum) || bytes <= 0)
    throw Error("Invalid allocation sample");
  return bytes;
};
