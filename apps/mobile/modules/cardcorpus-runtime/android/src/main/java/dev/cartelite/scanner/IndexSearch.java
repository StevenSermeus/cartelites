package dev.cartelite.scanner;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;

/** Exact masked cosine retrieval with bounded memory; no index-sized Java/JS arrays. */
public final class IndexSearch {
  private static final class Hit {
    final int index; final double similarity;
    Hit(int index, double similarity) { this.index = index; this.similarity = similarity; }
  }
  private static final Comparator<Hit> WORST = (a, b) -> {
    int score = Double.compare(a.similarity, b.similarity);
    return score == 0 ? Integer.compare(b.index, a.index) : score;
  };
  public static List<Map<String,Object>> search(File embeddings, List<Double> query, File mask, int top) throws IOException {
    int dimension = query.size();
    if (dimension < 1 || dimension > 4096 || top < 1 || top > 1000) throw new IOException("Invalid index query dimensions");
    long rowBytes = dimension * 4L, count = embeddings.length() / rowBytes;
    if (!embeddings.isFile() || !mask.isFile() || count < 1 || count > 2_000_000 || embeddings.length() % rowBytes != 0 || mask.length() != count) throw new IOException("Index/mask dimensions differ");
    float[] feature = new float[dimension]; double norm = 0;
    for (int i = 0; i < dimension; i++) {
      double value = query.get(i); if (!Double.isFinite(value)) throw new IOException("Non-finite index query");
      feature[i] = (float)value; norm += value * value;
    }
    if (!Double.isFinite(norm) || norm < 1e-12) throw new IOException("Empty index query");
    norm = Math.sqrt(norm); for (int i = 0; i < dimension; i++) feature[i] /= norm;
    int batchRows = Math.max(1, (1024 * 1024) / (dimension * 4));
    ByteBuffer vectors = ByteBuffer.allocate(batchRows * dimension * 4).order(ByteOrder.LITTLE_ENDIAN);
    ByteBuffer allowed = ByteBuffer.allocate(batchRows);
    PriorityQueue<Hit> best = new PriorityQueue<>(top, WORST);
    try (FileChannel data = new FileInputStream(embeddings).getChannel(); FileChannel selection = new FileInputStream(mask).getChannel()) {
      for (int start = 0; start < count; start += batchRows) {
        int rows = (int)Math.min(batchRows, count - start);
        vectors.clear(); vectors.limit(rows * dimension * 4);
        allowed.clear(); allowed.limit(rows);
        while (allowed.hasRemaining()) if (selection.read(allowed) < 0) throw new IOException("Truncated mask");
        allowed.flip();
        boolean anySelected = false;
        for (int row = 0; row < rows; row++) {
          byte selected = allowed.get(row);
          if (selected != 0 && selected != 1) throw new IOException("Invalid language mask");
          anySelected |= selected == 1;
        }
        // Language-sorted packs often exclude entire blocks. Keep exact scoring,
        // but do not read vectors that cannot contribute to this query.
        if (!anySelected) { data.position(data.position() + rows * rowBytes); continue; }
        while (vectors.hasRemaining()) if (data.read(vectors) < 0) throw new IOException("Truncated index");
        vectors.flip();
        for (int row = 0; row < rows; row++) {
          int selected = allowed.get();
          if (selected == 0) { vectors.position(vectors.position() + dimension * 4); continue; }
          if (selected != 1) throw new IOException("Invalid language mask");
          double score = 0;
          for (int col = 0; col < dimension; col++) score += feature[col] * vectors.getFloat();
          if (!Double.isFinite(score)) throw new IOException("Non-finite index vector");
          Hit hit = new Hit(start + row, score);
          if (best.size() < top) best.add(hit);
          else if (WORST.compare(hit, best.peek()) > 0) { best.poll(); best.add(hit); }
        }
      }
    }
    List<Hit> sorted = new ArrayList<>(best); sorted.sort(WORST.reversed());
    List<Map<String,Object>> result = new ArrayList<>();
    for (Hit hit : sorted) {
      Map<String,Object> item = new LinkedHashMap<>(); item.put("index", hit.index); item.put("similarity", hit.similarity); result.add(item);
    }
    return result;
  }
}
