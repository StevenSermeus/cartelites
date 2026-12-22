package dev.cartelite.scanner;

import static org.junit.Assert.*;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class IndexSearchTest {
  @Test public void excludedBlocksPreserveOffsetsAndRejectInvalidMasks() throws Exception {
    File root = InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir();
    File index = new File(root,"excluded.f32"), mask = new File(root,"excluded.mask");
    int rows=262147; // Two full 1 MiB blocks followed by three rows, dimension 2.
    byte[] allowed=new byte[rows]; allowed[rows-1]=1;
    try {
      try(java.io.RandomAccessFile file=new java.io.RandomAccessFile(index,"rw")) {
        file.setLength(rows*8L); file.seek((rows-1)*8L);
        file.write(ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putFloat(.8f).putFloat(.6f).array());
      }
      java.nio.file.Files.write(mask.toPath(),allowed);
      List<Map<String,Object>> hits=IndexSearch.search(index,Arrays.asList(1.0,0.0),mask,2);
      assertEquals(1,hits.size()); assertEquals(rows-1,hits.get(0).get("index"));
      assertEquals(.8,(Double)hits.get(0).get("similarity"),1e-6);
      allowed[rows-1]=0; java.nio.file.Files.write(mask.toPath(),allowed);
      assertTrue(IndexSearch.search(index,Arrays.asList(1.0,0.0),mask,2).isEmpty());
      allowed[1]=2; java.nio.file.Files.write(mask.toPath(),allowed);
      assertThrows(java.io.IOException.class,()->IndexSearch.search(index,Arrays.asList(1.0,0.0),mask,2));
    } finally { index.delete(); mask.delete(); }
  }
  @Test public void maskedSearchStreamsAcrossChunksAndOrdersTies() throws Exception {
    File root = InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir();
    File index = new File(root, "search-test.f32"), mask = new File(root, "search-test.mask");
    int rows = 132003; // More than one 1 MiB chunk of two-dimensional vectors.
    byte[] allowed = new byte[rows]; Arrays.fill(allowed, (byte)1); allowed[0] = 0;
    try {
      try (FileOutputStream stream = new FileOutputStream(index)) {
        ByteBuffer row = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN);
        for (int i = 0; i < rows; i++) {
          float x = i == 0 ? 1f : (i == rows - 2 || i == rows - 1 ? .9f : .1f);
          row.clear(); row.putFloat(x); row.putFloat((float)Math.sqrt(1 - x * x)); stream.write(row.array());
        }
      }
      try (FileOutputStream stream = new FileOutputStream(mask)) { stream.write(allowed); }
      List<Map<String,Object>> hits = IndexSearch.search(index, Arrays.asList(2.0, 0.0), mask, 2);
      assertEquals(2, hits.size());
      assertEquals(rows - 2, hits.get(0).get("index")); assertEquals(rows - 1, hits.get(1).get("index"));
      assertEquals(.9, (Double)hits.get(0).get("similarity"), 1e-6);
      List<List<Map<String,Object>>> batch = IndexSearch.searchBatch(index, Arrays.asList(Arrays.asList(2.0, 0.0), Arrays.asList(0.0, 1.0)), mask, 2);
      assertEquals(hits, batch.get(0));
      assertEquals(IndexSearch.search(index, Arrays.asList(0.0, 1.0), mask, 2), batch.get(1));
      allowed[3] = 2;
      try (FileOutputStream stream = new FileOutputStream(mask)) { stream.write(allowed); }
      assertThrows(java.io.IOException.class, () -> IndexSearch.search(index, Arrays.asList(1.0, 0.0), mask, 2));
    } finally { index.delete(); mask.delete(); }
  }
}
