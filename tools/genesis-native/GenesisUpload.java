package expo.modules.updates;

import android.content.Context;
import android.util.Base64;
import com.google.android.gms.tasks.Tasks;
import com.google.android.play.core.integrity.IntegrityManagerFactory;
import com.google.android.play.core.integrity.IntegrityTokenRequest;
import java.io.*;
import java.net.URL;
import java.security.MessageDigest;
import java.util.UUID;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class GenesisUpload {
  private static final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
  private static boolean queued;
  static synchronized void schedule(Context context) {
    if(queued)return;
    queued=true;
    worker.schedule(()->{
      long retry=0;
      try{
        JSONObject report=GenesisJournal.snapshot();
        if(report==null)return;
        report.put("sentAt",System.currentTimeMillis()).put("salt",UUID.randomUUID().toString());
        String body=report.toString();
        String nonce=Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(body.getBytes("UTF-8")),
          Base64.NO_WRAP|Base64.NO_PADDING|Base64.URL_SAFE);
        IntegrityTokenRequest request=IntegrityTokenRequest.builder().setNonce(nonce).build();
        String token=Tasks.await(IntegrityManagerFactory.create(context).requestIntegrityToken(request),25,TimeUnit.SECONDS).token();
        HttpsURLConnection connection=(HttpsURLConnection)new URL("https://yhanxndaqbmuzbdqlblu.supabase.co/functions/v1/genesis-native-observe").openConnection();
        try{
          connection.setConnectTimeout(8000);connection.setReadTimeout(15000);
          connection.setInstanceFollowRedirects(false);
          connection.setRequestMethod("POST");connection.setDoOutput(true);
          connection.setRequestProperty("Content-Type","application/json");
          connection.setRequestProperty("Authorization","Bearer __GENESIS_PUBLIC_ANON_JWT__");
          byte[] bytes=new JSONObject().put("body",body).put("token",token).toString().getBytes("UTF-8");
          connection.setFixedLengthStreamingMode(bytes.length);
          try(OutputStream stream=connection.getOutputStream()){stream.write(bytes);}
          if(connection.getResponseCode()!=204||!nonce.equals(connection.getHeaderField("X-Genesis-Ack")))
            throw new IOException("No authenticated acknowledgement");
          GenesisJournal.ack(report.getLong("sequence"));
          retry=5;
        }finally{connection.disconnect();}
      }catch(Exception ignored){ /* The next process start retries the durable outbox. */ }
      finally{
        synchronized(GenesisUpload.class){queued=false;}
        if(retry>0) schedule(context);
      }
    },5,TimeUnit.SECONDS);
  }
}
