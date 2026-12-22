package dev.cartelite.scanner;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.MappedByteBuffer;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/** Exact masked cosine retrieval over a memory-mapped index; several queries share one pass. */
public final class IndexSearch {
  private static final class Hit {
    final int index; final double similarity;
    Hit(int index, double similarity) { this.index = index; this.similarity = similarity; }
  }
  private static final Comparator<Hit> WORST = (a, b) -> {
    int score = Double.compare(a.similarity, b.similarity);
    return score == 0 ? Integer.compare(b.index, a.index) : score;
  };
  private static final class Mapped {
    final MappedByteBuffer bytes; final FloatBuffer vectors; final int count;
    Mapped(MappedByteBuffer bytes, int count) {
      this.bytes = bytes; this.count = count;
      this.vectors = bytes.order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();
    }
  }
  private static final int THREADS = Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors()));
  private static final ExecutorService POOL = Executors.newFixedThreadPool(THREADS, task -> {
    Thread thread = new Thread(task, "cardcorpus-index"); thread.setDaemon(true); return thread;
  });
  // Main and picker indexes; mappings are page cache, not Java heap.
  private static final LinkedHashMap<String, Mapped> MAPPED = new LinkedHashMap<>(4, .75f, true);

  private static synchronized Mapped map(File embeddings, int dimension) throws IOException {
    long rowBytes = dimension * 4L, length = embeddings.length();
    if (!embeddings.isFile() || length % rowBytes != 0 || length / rowBytes < 1 || length / rowBytes > 2_000_000 || length > Integer.MAX_VALUE)
      throw new IOException("Index/mask dimensions differ");
    String key = embeddings.getCanonicalPath() + ":" + length + ":" + embeddings.lastModified() + ":" + dimension;
    Mapped mapped = MAPPED.get(key);
    if (mapped != null) return mapped;
    try (FileChannel channel = new FileInputStream(embeddings).getChannel()) {
      mapped = new Mapped(channel.map(FileChannel.MapMode.READ_ONLY, 0, length), (int)(length / rowBytes));
    }
    MAPPED.put(key, mapped);
    while (MAPPED.size() > 2) MAPPED.remove(MAPPED.keySet().iterator().next());
    return mapped;
  }

  /** Faults the index into the page cache before the first scan. */
  public static void preload(File embeddings, int dimension) throws IOException {
    map(embeddings, dimension).bytes.load();
  }

  public static synchronized void releaseMemory() { MAPPED.clear(); }

  public static List<Map<String,Object>> search(File embeddings, List<Double> query, File mask, int top) throws Exception {
    return searchBatch(embeddings, Collections.singletonList(query), mask, top).get(0);
  }

  public static List<List<Map<String,Object>>> searchBatch(File embeddings, List<List<Double>> queries, File mask, int top) throws Exception {
    if (queries.isEmpty() || queries.size() > 16) throw new IOException("Invalid index query count");
    int dimension = queries.get(0).size();
    if (dimension < 1 || dimension > 4096 || top < 1 || top > 1000) throw new IOException("Invalid index query dimensions");
    float[][] features = new float[queries.size()][dimension];
    for (int q = 0; q < queries.size(); q++) {
      List<Double> query = queries.get(q);
      if (query.size() != dimension) throw new IOException("Invalid index query dimensions");
      double norm = 0;
      for (int i = 0; i < dimension; i++) {
        double value = query.get(i); if (!Double.isFinite(value)) throw new IOException("Non-finite index query");
        features[q][i] = (float)value; norm += value * value;
      }
      if (!Double.isFinite(norm) || norm < 1e-12) throw new IOException("Empty index query");
      norm = Math.sqrt(norm); for (int i = 0; i < dimension; i++) features[q][i] /= norm;
    }
    Mapped index = map(embeddings, dimension);
    int count = index.count;
    if (!mask.isFile() || mask.length() != count) throw new IOException("Index/mask dimensions differ");
    byte[] allowed = new byte[count];
    try (FileInputStream stream = new FileInputStream(mask)) {
      int read = 0;
      while (read < count) { int n = stream.read(allowed, read, count - read); if (n < 0) throw new IOException("Truncated mask"); read += n; }
    }
    for (byte selected : allowed) if (selected != 0 && selected != 1) throw new IOException("Invalid language mask");

    int span = (count + THREADS - 1) / THREADS;
    List<Future<List<PriorityQueue<Hit>>>> parts = new ArrayList<>();
    for (int t = 0; t < THREADS; t++) {
      int from = t * span, to = Math.min(count, from + span);
      if (from >= to) break;
      parts.add(POOL.submit(() -> scan(index.vectors.duplicate(), allowed, features, dimension, from, to, top)));
    }
    List<PriorityQueue<Hit>> best = new ArrayList<>();
    for (int q = 0; q < features.length; q++) best.add(new PriorityQueue<>(top, WORST));
    for (Future<List<PriorityQueue<Hit>>> part : parts) {
      List<PriorityQueue<Hit>> found;
      try { found = part.get(); }
      catch (java.util.concurrent.ExecutionException failure) {
        if (failure.getCause() instanceof IOException) throw (IOException)failure.getCause();
        throw failure;
      }
      for (int q = 0; q < features.length; q++) for (Hit hit : found.get(q)) offer(best.get(q), hit, top);
    }
    List<List<Map<String,Object>>> results = new ArrayList<>();
    for (PriorityQueue<Hit> queue : best) {
      List<Hit> sorted = new ArrayList<>(queue); sorted.sort(WORST.reversed());
      List<Map<String,Object>> result = new ArrayList<>();
      for (Hit hit : sorted) {
        Map<String,Object> item = new LinkedHashMap<>(); item.put("index", hit.index); item.put("similarity", hit.similarity); result.add(item);
      }
      results.add(result);
    }
    return results;
  }

  private static void offer(PriorityQueue<Hit> queue, Hit hit, int top) {
    if (queue.size() < top) queue.add(hit);
    else if (WORST.compare(hit, queue.peek()) > 0) { queue.poll(); queue.add(hit); }
  }

  private static List<PriorityQueue<Hit>> scan(FloatBuffer vectors, byte[] allowed, float[][] features, int dimension, int from, int to, int top) throws IOException {
    List<PriorityQueue<Hit>> best = new ArrayList<>();
    for (float[] ignored : features) best.add(new PriorityQueue<>(top, WORST));
    int batchRows = Math.max(1, (1024 * 1024) / (dimension * 4));
    float[] block = new float[batchRows * dimension];
    for (int start = from; start < to; start += batchRows) {
      int rows = Math.min(batchRows, to - start);
      boolean anySelected = false;
      for (int row = 0; row < rows && !anySelected; row++) anySelected = allowed[start + row] == 1;
      // Language-sorted packs exclude whole blocks; their pages are never touched.
      if (!anySelected) continue;
      vectors.position(start * dimension);
      vectors.get(block, 0, rows * dimension);
      for (int row = 0; row < rows; row++) {
        if (allowed[start + row] == 0) continue;
        int offset = row * dimension;
        for (int q = 0; q < features.length; q++) {
          float[] feature = features[q];
          double score = 0;
          for (int col = 0; col < dimension; col++) score += feature[col] * block[offset + col];
          if (!Double.isFinite(score)) throw new IOException("Non-finite index vector");
          PriorityQueue<Hit> queue = best.get(q);
          // Rows ascend within a thread, so an equal score never beats the retained hit.
          if (queue.size() >= top && score <= queue.peek().similarity) continue;
          offer(queue, new Hit(start + row, score), top);
        }
      }
    }
    return best;
  }
}
