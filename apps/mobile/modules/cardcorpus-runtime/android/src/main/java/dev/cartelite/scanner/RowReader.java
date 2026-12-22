package dev.cartelite.scanner;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Catalogue shard rows parsed natively; JSON.parse of a 500 KB shard on the JS thread
 * cost more than the whole index search. */
public final class RowReader {
  private static final LinkedHashMap<String, JSONArray> SHARDS = new LinkedHashMap<>(32, .75f, true);

  public static List<Map<String,Object>> read(File shard, List<Integer> positions) throws Exception {
    String key = shard.getCanonicalPath() + ":" + shard.length() + ":" + shard.lastModified();
    JSONArray rows;
    synchronized (SHARDS) { rows = SHARDS.get(key); }
    if (rows == null) {
      rows = new JSONArray(new String(Files.readAllBytes(shard.toPath()), StandardCharsets.UTF_8));
      synchronized (SHARDS) {
        SHARDS.put(key, rows);
        while (SHARDS.size() > 32) SHARDS.remove(SHARDS.keySet().iterator().next());
      }
    }
    List<Map<String,Object>> result = new ArrayList<>();
    for (int position : positions) {
      JSONObject row = position >= 0 && position < rows.length() ? rows.optJSONObject(position) : null;
      result.add(row == null ? new LinkedHashMap<>() : map(row));
    }
    return result;
  }

  public static void releaseMemory() { synchronized (SHARDS) { SHARDS.clear(); } }

  // JSON null reads as undefined in the engine either way, so it is dropped.
  private static Map<String,Object> map(JSONObject object) {
    Map<String,Object> result = new LinkedHashMap<>();
    for (Iterator<String> keys = object.keys(); keys.hasNext();) {
      String name = keys.next();
      Object value = convert(object.opt(name));
      if (value != null) result.put(name, value);
    }
    return result;
  }

  private static Object convert(Object value) {
    if (value == null || value == JSONObject.NULL) return null;
    if (value instanceof JSONObject) return map((JSONObject)value);
    if (value instanceof JSONArray) {
      JSONArray array = (JSONArray)value;
      List<Object> list = new ArrayList<>();
      for (int i = 0; i < array.length(); i++) { Object item = convert(array.opt(i)); if (item != null) list.add(item); }
      return list;
    }
    return value;
  }
}
