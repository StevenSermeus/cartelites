package dev.cartelite.scanner;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Native port of ctcScoring.ts: the same scaled forward algorithm with the same
 * log-domain fallback. Hermes interprets these loops roughly fifty times slower. */
public final class CtcScorer {
  /** Best log-likelihood over every strip and spelling, one value per group. */
  public static List<Double> score(File logitsFile, List<Integer> shape, String charset, List<List<String>> groups) throws IOException {
    if (shape.size() != 3 || shape.get(0) < 1 || shape.get(1) < 1 || shape.get(2) < 1) throw new IOException("Dimensions CTC invalides");
    final int batch = shape.get(0), frames = shape.get(1), classes = shape.get(2);
    if (classes != charset.length() + 1) throw new IOException("Alphabet CTC incompatible");
    byte[] bytes = Files.readAllBytes(logitsFile.toPath());
    if ((long)bytes.length != (long)batch * frames * classes * 4) throw new IOException("Dimensions CTC invalides");
    final float[] logits = new float[batch * frames * classes];
    ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(logits);
    final double[] probabilities = new double[logits.length];
    for (int frame = 0; frame < batch * frames; frame++) {
      int offset = frame * classes;
      double maximum = Double.NEGATIVE_INFINITY;
      for (int c = 0; c < classes; c++) maximum = Math.max(maximum, logits[offset + c]);
      if (!Double.isFinite(maximum)) throw new IOException("Logits CTC invalides");
      double sum = 0;
      for (int c = 0; c < classes; c++) {
        double value = logits[offset + c];
        if (!Double.isFinite(value)) throw new IOException("Logits CTC invalides");
        sum += probabilities[offset + c] = Math.exp(value - maximum);
      }
      for (int c = 0; c < classes; c++) probabilities[offset + c] /= sum;
    }
    final int stride = frames * classes;
    List<Double> result = new ArrayList<>();
    for (List<String> spellings : groups) {
      double best = Double.NEGATIVE_INFINITY;
      for (String text : spellings) {
        if (text.isEmpty()) continue;
        int[] target = new int[text.length() * 2 + 1];
        boolean known = true;
        for (int i = 0; i < text.length(); i++) {
          int index = charset.indexOf(text.charAt(i));
          if (index < 0) { known = false; break; }
          target[i * 2 + 1] = index + 1;
        }
        if (!known) continue;
        int minimumFrames = text.length();
        for (int i = 1; i < text.length(); i++) if (text.charAt(i) == text.charAt(i - 1)) minimumFrames++;
        if (minimumFrames > frames) continue;
        int states = target.length;
        boolean[] canSkip = new boolean[states];
        for (int s = 2; s < states; s++) canSkip[s] = target[s] != 0 && target[s] != target[s - 2];
        double[] previous = new double[states], next = new double[states];
        for (int strip = 0; strip < batch; strip++) {
          Arrays.fill(previous, 0);
          previous[0] = 1;
          double logScale = 0;
          boolean underflow = false, exhausted = false;
          for (int frame = 0; frame < frames; frame++) {
            int offset = strip * stride + frame * classes;
            double scale = 0;
            for (int state = 0; state < states; state++) {
              double value = previous[state];
              if (state > 0) value += previous[state - 1];
              if (canSkip[state]) value += previous[state - 2];
              double before = value;
              value *= probabilities[offset + target[state]];
              if (before > 0 && value == 0) underflow = true;
              next[state] = value;
              scale = Math.max(scale, value);
            }
            if (scale == 0) { exhausted = true; break; }
            for (int state = 0; state < states; state++) next[state] /= scale;
            logScale += Math.log(scale);
            double[] swap = previous; previous = next; next = swap;
          }
          double score;
          if (exhausted) score = logDomain(logits, strip * stride, frames, classes, target);
          else {
            double terminal = previous[states - 1] + (states > 1 ? previous[states - 2] : 0);
            score = terminal == 0 || underflow ? logDomain(logits, strip * stride, frames, classes, target) : logScale + Math.log(terminal);
          }
          best = Math.max(best, score);
        }
      }
      result.add(best);
    }
    return result;
  }

  private static double logAdd(double a, double b) {
    if (a == Double.NEGATIVE_INFINITY) return b;
    if (b == Double.NEGATIVE_INFINITY) return a;
    double m = Math.max(a, b);
    return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
  }

  private static double logDomain(float[] logits, int base, int frames, int classes, int[] target) {
    double[] previous = new double[target.length];
    Arrays.fill(previous, Double.NEGATIVE_INFINITY);
    previous[0] = 0;
    for (int t = 0; t < frames; t++) {
      int at = base + t * classes;
      double maximum = Double.NEGATIVE_INFINITY;
      for (int c = 0; c < classes; c++) maximum = Math.max(maximum, logits[at + c]);
      double z = 0;
      for (int c = 0; c < classes; c++) z += Math.exp(logits[at + c] - maximum);
      z = maximum + Math.log(z);
      double[] next = new double[target.length];
      for (int s = 0; s < target.length; s++) {
        double value = previous[s];
        if (s > 0) value = logAdd(value, previous[s - 1]);
        if (s > 1 && target[s] != 0 && target[s] != target[s - 2]) value = logAdd(value, previous[s - 2]);
        next[s] = value + logits[at + target[s]] - z;
      }
      previous = next;
    }
    return logAdd(previous[previous.length - 1], previous[previous.length - 2]);
  }
}
