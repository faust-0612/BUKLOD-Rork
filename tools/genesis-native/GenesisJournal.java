package expo.modules.updates;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.os.Build;
import android.util.AtomicFile;
import java.io.*;
import java.security.MessageDigest;
import java.util.UUID;
import org.json.*;

// Native-only durable outbox. Unresolved records are evidence gaps, never inferred successes.
public final class GenesisJournal {
  private static Context app;
  private static AtomicFile journal;
  private static JSONObject state;
  private static String attempt;
  private static long version;
  private static boolean disabled;
  private static String random() { return UUID.randomUUID().toString(); }
  private static JSONObject load() throws Exception {
    if(journal.getBaseFile().exists())return new JSONObject(new String(journal.readFully(),"UTF-8"));
    return new JSONObject().put("installation",random()).put("sequence",0).put("events",new JSONArray());
  }
  private static void persist() throws Exception {
    byte[] bytes=state.toString().getBytes("UTF-8");
    FileOutputStream stream=journal.startWrite();
    try{stream.write(bytes);journal.finishWrite(stream);}
    catch(Exception e){journal.failWrite(stream);throw e;}
  }
  private static void record(String type,String value) throws Exception {
    long seq=state.getLong("sequence")+1;
    JSONArray events=state.getJSONArray("events");
    if(events.length()>=256){events.remove(0);state.put("lostEvents",true);}
    events.put(new JSONObject().put("sequence",seq).put("at",System.currentTimeMillis())
      .put("pid",android.os.Process.myPid()).put("attempt",attempt).put("build",version)
      .put("kind",type).put("value",value));
    state.put("sequence",seq);
    persist();
    GenesisUpload.schedule(app);
  }
  static synchronized JSONObject snapshot() throws Exception {
    if(disabled||state==null||state.getJSONArray("events").length()==0)return null;
    return new JSONObject(state.toString());
  }
  static synchronized void ack(long through) throws Exception {
    JSONArray list=state.getJSONArray("events");
    while(list.length()>0&&list.getJSONObject(0).getLong("sequence")<=through)list.remove(0);
    persist();
  }
  public static synchronized void start(Context context) {
    if(app!=null||disabled)return;
    try{
      app=context.getApplicationContext();
      if(!"org.mzbministry.buklod".equals(app.getPackageName())){disabled=true;return;}
      version=app.getPackageManager().getPackageInfo(app.getPackageName(),0).versionCode;
      if(version!=33){disabled=true;return;}
      journal=new AtomicFile(new File(app.getNoBackupFilesDir(),"genesis-native-v1.json"));
      state=load();
      JSONObject previous=state.optJSONObject("current");
      begin();
      if(previous!=null&&Build.VERSION.SDK_INT>=30)exits(previous);
    }catch(Exception e){disabled=true;}
  }
  private static void begin() throws Exception {
    attempt=random();
    state.put("current",new JSONObject().put("id",attempt).put("pid",android.os.Process.myPid())
      .put("at",System.currentTimeMillis()));
    record("start","");
  }
  @android.annotation.TargetApi(30)
  private static void exits(JSONObject prev) throws Exception {
    ActivityManager am=(ActivityManager)app.getSystemService(Context.ACTIVITY_SERVICE);
    for(ApplicationExitInfo x:am.getHistoricalProcessExitReasons(app.getPackageName(),prev.getInt("pid"),8)){
      if(x.getTimestamp()<prev.getLong("at")||x.getTimestamp()>=state.getJSONObject("current").getLong("at"))continue;
      int r=x.getReason();
      boolean crash=r==ApplicationExitInfo.REASON_CRASH||r==ApplicationExitInfo.REASON_CRASH_NATIVE||r==ApplicationExitInfo.REASON_ANR;
      record(crash?"previousCrash":"previousExit",prev.getString("id"));
      break;
    }
  }
  public static synchronized void selected(UUID id,boolean embedded,boolean reload){
    if(disabled||state==null)return;
    try{
      if(reload)begin();
      record(embedded?"embedded":"selected",id==null?"unknown":id.toString());
    }catch(Exception e){disabled=true;}
  }
  public static synchronized void outcome(boolean ready){
    if(disabled||state==null)return;
    try{record(ready?"content":"exception","");}catch(Exception e){disabled=true;}
  }
  public static synchronized void offer(String client,UUID id,boolean directive,String branch){
    if(disabled||state==null)return;
    try{
      byte[] h=MessageDigest.getInstance("SHA-256").digest(("genesis-v1:"+client).getBytes("UTF-8"));
      StringBuilder hash=new StringBuilder();
      for(byte b:h)hash.append(String.format(java.util.Locale.ROOT,"%02x",b&255));
      state.put("clientHash",hash.toString());
      if(branch!=null&&branch.matches("[a-zA-Z0-9_./-]{1,120}"))record("route",branch);
      record(directive?"directive":id==null?"noManifest":"offer",id==null?"":id.toString());
    }catch(Exception e){disabled=true;}
  }
}
